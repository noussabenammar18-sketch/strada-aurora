// Synthesised engine and tyre sound with Web Audio (no audio files).
export class EngineAudio {
  constructor() {
    this.ctx = null;
    this.active = false;
  }

  start() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);

    // --- engine ---
    this.o1 = ctx.createOscillator();
    this.o1.type = 'sawtooth';
    this.o2 = ctx.createOscillator();
    this.o2.type = 'square';
    this.o3 = ctx.createOscillator();
    this.o3.type = 'sine';
    this.eg = ctx.createGain();
    this.eg.gain.value = 0.15;
    this.lp = ctx.createBiquadFilter();
    this.lp.type = 'lowpass';
    this.lp.frequency.value = 500;
    this.lp.Q.value = 1.1;
    this.o1.connect(this.eg);
    this.o2.connect(this.eg);
    this.o3.connect(this.eg);
    this.eg.connect(this.lp);
    this.lp.connect(this.master);
    this.o1.start();
    this.o2.start();
    this.o3.start();

    // --- noise for skids / wind ---
    const len = Math.floor(ctx.sampleRate * 2);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = ctx.createBufferSource();
    this.noise.buffer = buf;
    this.noise.loop = true;
    this.bp = ctx.createBiquadFilter();
    this.bp.type = 'bandpass';
    this.bp.frequency.value = 650;
    this.bp.Q.value = 0.8;
    this.skidG = ctx.createGain();
    this.skidG.gain.value = 0;
    this.noise.connect(this.bp);
    this.bp.connect(this.skidG);
    this.skidG.connect(this.master);
    this.noise.start();
  }

  update(rpm, throttle, slide, speed, active) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const target = active ? 0.5 : 0;
    if (Math.abs(target - (this.activeGain ?? 0)) > 0.01) {
      this.master.gain.setTargetAtTime(target, t, 0.2);
      this.activeGain = target;
    }
    if (!active) return;

    const f = Math.max(28, Math.min(340, (rpm / 60) * 2.0));
    this.o1.frequency.setTargetAtTime(f, t, 0.04);
    this.o2.frequency.setTargetAtTime(f * 0.5, t, 0.05);
    this.o3.frequency.setTargetAtTime(f * 0.25, t, 0.05);
    const load = 0.3 + 0.7 * throttle;
    this.lp.frequency.setTargetAtTime(320 + rpm * 0.45 + throttle * 1500, t, 0.06);
    this.eg.gain.setTargetAtTime(0.12 * load + 0.04, t, 0.05);

    const sk = Math.max(0, Math.min(1, slide)) * Math.min(1, speed / 12);
    this.skidG.gain.setTargetAtTime(sk * 0.32, t, 0.05);
    this.bp.frequency.setTargetAtTime(600 + speed * 12, t, 0.1);
  }
}
