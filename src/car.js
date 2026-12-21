// Vehicle physics: a dynamic bicycle model with slip angles, weight transfer,
// a friction-limited rear axle (power oversteer), engine curve, auto gearbox and slope forces.
import * as THREE from 'three';

const clamp = THREE.MathUtils.clamp;
const G = 9.81;

export class Vehicle {
  constructor(spec) {
    this.spec = spec;
    this.reset(0, 0, 0, 0);
  }

  reset(x, z, heading, y = 0) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.heading = heading;
    this.vx = 0;
    this.vy = 0;
    this.r = 0;
    this.steer = 0;
    this.throttle = 0;
    this.brake = 0;
    this.reverse = false;
    this.gearIdx = 0;
    this.rpm = this.spec.idle;
    this.gearLabel = '1';
    this.ax = 0;
    this.ay = 0;
    this.prevVx = 0;
    this.speed = 0;
    this.slide = 0;
    this.damage = 0;
    this.revTimer = 0;
    this.shiftTimer = 0;
    this.boost = 0;
    this.wheelSpin = 0;
    this.onRail = 0;
  }

  get gearRatio() {
    if (this.reverse) return 3.3;
    return this.spec.gears[this.gearIdx];
  }

  powerAt(rpm) {
    const s = this.spec;
    const x = clamp(rpm, s.idle, s.redline);
    let f;
    if (x <= s.peakRpm) f = 0.42 + 0.58 * Math.pow(x / s.peakRpm, 0.8);
    else f = 1 - 0.34 * Math.pow((x - s.peakRpm) / (s.redline - s.peakRpm), 1.8);
    return s.power * f;
  }

  // input: { throttle 0..1, brake 0..1, steer -1..1 (+1 = left), handbrake 0..1 }
  // env: { pitch (rad, uphill positive), gripMul }
  update(dt, input, env = {}) {
    const s = this.spec;
    const m = s.mass;
    const a = s.front;
    const b = s.rear;
    const L = a + b;
    const Iz = m * a * b;
    const pitch = env.pitch || 0;
    const gripMul = env.gripMul ?? 1;

    const vxs = this.vx;
    const speed = Math.hypot(this.vx, this.vy);

    // ---------- steering ----------
    const maxSteer = clamp(1.25 * L * s.grip * G / Math.max(speed * speed, 1), 0.028, 0.58);
    const steerTarget = input.steer * maxSteer;
    const rate = 3.4 * dt;
    this.steer += clamp(steerTarget - this.steer, -rate, rate);

    // ---------- pedals ----------
    this.throttle += (input.throttle - this.throttle) * Math.min(1, dt * 9);
    this.brake += (input.brake - this.brake) * Math.min(1, dt * 14);

    // ---------- reverse logic ----------
    if (!this.reverse) {
      if (input.brake > 0.5 && input.throttle < 0.15 && Math.abs(this.vx) < 0.8) {
        this.revTimer += dt;
        if (this.revTimer > 0.22) {
          this.reverse = true;
          this.gearIdx = 0;
          this.revTimer = 0;
        }
      } else this.revTimer = 0;
    } else if (input.throttle > 0.4 && Math.abs(this.vx) < 0.8) {
      this.reverse = false;
      this.gearIdx = 0;
    }

    let throttleFwd = this.throttle;
    let brakeAmt = this.brake;
    let driveSign = 1;
    if (this.reverse) {
      throttleFwd = this.brake;
      brakeAmt = this.throttle;
      driveSign = -1;
    }

    // ---------- gearbox ----------
    const wheelOmega = Math.abs(this.vx) / s.wheelR;
    const ratio = this.gearRatio * s.final;
    const wheelRpm = (wheelOmega * ratio * 60) / (2 * Math.PI);

    if (this.shiftTimer > 0) this.shiftTimer -= dt;
    if (!this.reverse && this.shiftTimer <= 0 && Math.abs(this.vx) > 1) {
      if (wheelRpm > s.redline * 0.95 && this.gearIdx < s.gears.length - 1 && throttleFwd > 0.15) {
        this.gearIdx++;
        this.shiftTimer = 0.17;
      } else if (wheelRpm < s.redline * 0.4 && this.gearIdx > 0) {
        this.gearIdx--;
        this.shiftTimer = 0.12;
      }
    }
    const wheelRpm2 = (wheelOmega * this.gearRatio * s.final * 60) / (2 * Math.PI);
    const launchRpm = s.idle + throttleFwd * (s.launchRpm - s.idle);
    let rpm = Math.max(wheelRpm2, launchRpm, s.idle);
    rpm = Math.min(rpm, s.redline + 120);
    this.rpm += (rpm - this.rpm) * Math.min(1, dt * 18);
    this.gearLabel = this.reverse ? 'R' : String(this.gearIdx + 1);

    // ---------- vertical loads ----------
    const down = s.downforce * this.vx * this.vx;
    const wf0 = (m * G * b) / L;
    const wr0 = (m * G * a) / L;
    const shift = (m * this.ax * s.cgH) / L;
    let Fzf = Math.max(wf0 - shift + down * 0.46, m * G * 0.08);
    let Fzr = Math.max(wr0 + shift + down * 0.54, m * G * 0.08);

    // ---------- lateral tire forces ----------
    const mu = s.grip * gripMul * (this.damage > 80 ? 0.88 : 1);
    const rearMu = input.handbrake > 0.3 ? mu * 0.52 : mu;
    const peak = 0.115;
    const vRef = Math.abs(this.vx) + 0.8;
    const dirSign = this.vx < -0.2 ? -1 : 1;
    const alphaF = Math.atan2(this.vy + a * this.r, vRef) - this.steer * dirSign;
    const alphaR = Math.atan2(this.vy - b * this.r, vRef);
    const maxF = mu * Fzf;
    const maxR = rearMu * Fzr;
    const Fyf = -clamp(((mu * Fzf) / peak) * alphaF, -maxF, maxF);
    const Fyr = -clamp(((rearMu * Fzr) / peak) * alphaR, -maxR, maxR);

    // ---------- drive force ----------
    const lagT = Math.min(1, dt / Math.max(s.lag, 0.02));
    this.boost += (throttleFwd - this.boost) * lagT;
    let drivePower = this.powerAt(this.rpm) * throttleFwd * 0.85;
    if (s.lag > 0.1) drivePower *= 0.5 + 0.5 * this.boost;
    if (this.rpm > s.redline * 0.995) drivePower *= 0.15;
    if (this.shiftTimer > 0) drivePower *= 0.35;
    if (this.damage > 75) drivePower *= 0.8;
    let Fdrive = (driveSign * drivePower) / Math.max(Math.abs(this.vx), 2.8);
    if (this.reverse) Fdrive *= 0.55;
    // friction circle on the driven (rear) axle
    const dir = Math.sign(Fdrive) || 1;
    const gripRear = mu * Fzr;
    const driveLimit = Math.sqrt(Math.max(0, gripRear * gripRear - Math.min(Fyr * Fyr, gripRear * gripRear * 0.96))) * 0.99;
    Fdrive = dir * Math.min(Math.abs(Fdrive), driveLimit);

    // ---------- brakes ----------
    const moveDir = Math.sign(this.vx) || 0;
    let Fbrake = 0;
    if (brakeAmt > 0.01 && Math.abs(this.vx) > 0.05) {
      const total = mu * (Fzf + Fzr) * 1.05;
      Fbrake -= moveDir * Math.min(brakeAmt * s.brake, total);
    }
    let Fhand = 0;
    if (input.handbrake > 0.01 && Math.abs(this.vx) > 0.05) {
      Fhand -= moveDir * Math.min(input.handbrake * mu * Fzr * 0.9, mu * Fzr * 0.9);
    }
    // engine braking
    let Feng = 0;
    if (throttleFwd < 0.05 && Math.abs(this.vx) > 1.5) {
      Feng -= moveDir * 0.045 * this.powerAt(this.rpm) / Math.max(Math.abs(this.vx), 4);
    }

    // ---------- resistances ----------
    const Fdrag = -s.drag * this.vx * Math.abs(this.vx) * (env.dragMul ?? 1);
    const Froll = -(s.rollK ?? 24) * this.vx;
    const Fslope = -m * G * Math.sin(pitch);

    const Fx = Fdrive + Fbrake + Fhand + Feng + Fdrag + Froll + Fslope;

    // ---------- integrate ----------
    this.ax = Fx / m;
    this.ay = (Fyf * Math.cos(this.steer) + Fyr) / m;
    this.vx += (this.ax + this.vy * this.r) * dt;
    this.vy += (this.ay - this.vx * this.r) * dt;
    this.r += ((a * Fyf * Math.cos(this.steer) - b * Fyr) / Iz) * dt;
    this.r = clamp(this.r, -2.4, 2.4);
    this.vy = clamp(this.vy, -22, 22);

    // ---------- low speed stabilisation (kinematic blend) ----------
    const sp = Math.abs(this.vx);
    if (sp < 2.4) {
      const kin = (this.vx * Math.tan(this.steer)) / L;
      const bl = 1 - sp / 2.4;
      this.r += (kin - this.r) * Math.min(1, bl * dt * 14);
      this.vy *= Math.max(0, 1 - bl * dt * 7);
    }
    // stop creeping
    if (Math.abs(this.vx) < 0.3 && throttleFwd < 0.02) this.vx *= Math.max(0, 1 - dt * 12);
    if (Math.abs(this.vx) < 0.12) this.vx = brakeAmt > 0.1 || throttleFwd < 0.01 ? 0 : this.vx;

    // ---------- derived ----------
    this.heading += this.r * dt;
    this.speed = Math.hypot(this.vx, this.vy);
    const slideVal =
      clamp((Math.abs(this.vy) - 1.1) / 5, 0, 1) + (input.handbrake > 0.3 && sp > 4 ? 0.45 : 0);
    this.slide = clamp(slideVal, 0, 1);
    this.wheelSpin += (this.vx / s.wheelR) * dt;
    this.onRail = Math.max(0, (env.rail || 0) * 0.5);
  }

  // World-space velocity vector.
  worldVelocity() {
    const fx = Math.sin(this.heading);
    const fz = Math.cos(this.heading);
    const lx = Math.cos(this.heading);
    const lz = -Math.sin(this.heading);
    return { x: fx * this.vx + lx * this.vy, z: fz * this.vx + lz * this.vy };
  }

  setWorldVelocity(wx, wz) {
    const fx = Math.sin(this.heading);
    const fz = Math.cos(this.heading);
    const lx = Math.cos(this.heading);
    const lz = -Math.sin(this.heading);
    this.vx = wx * fx + wz * fz;
    this.vy = wx * lx + wz * lz;
  }
}
