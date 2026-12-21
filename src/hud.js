// HUD: speedometer gauge (canvas), minimap, timers, progress, toasts.
import { SECTIONS } from './road.js';

const $ = (id) => document.getElementById(id);

export function fmtTime(t) {
  if (t == null || !isFinite(t)) return '--:--.--';
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  const c = Math.floor((t * 100) % 100);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`;
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class Hud {
  constructor(road) {
    this.road = road;
    this.el = {
      hud: $('hud'),
      mode: $('hud-mode'),
      time: $('hud-time'),
      sub: $('hud-sub'),
      fill: $('progress-fill'),
      label: $('progress-label'),
      toast: $('toast'),
      damage: $('damage'),
      dbar: $('damage-bar'),
    };
    this.gauge = $('gauge');
    this.g = this.gauge.getContext('2d');
    this.mini = $('minimap');
    this.m = this.mini.getContext('2d');
    this.cache = {};
    this.toastTimer = 0;

    // minimap transform + static road layer
    const MW = 150, MH = 230, PAD = 14;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of road.samples) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    const dx = maxX - minX, dz = maxZ - minZ;
    const scale = Math.min((MW - PAD * 2) / dx, (MH - PAD * 2) / dz);
    const ox = (MW - dx * scale) / 2 - minX * scale;
    const oy = (MH - dz * scale) / 2 + maxZ * scale;
    this.map = (x, z) => [ox + x * scale, oy - z * scale];

    const base = document.createElement('canvas');
    base.width = MW; base.height = MH;
    const b = base.getContext('2d');
    const S = road.samples;
    b.lineJoin = 'round';
    b.lineCap = 'round';
    for (const pass of [0, 1]) {
      b.beginPath();
      for (let i = 0; i < S.length; i += 6) {
        const [px, py] = this.map(S[i].x, S[i].z);
        if (i === 0) b.moveTo(px, py); else b.lineTo(px, py);
      }
      b.strokeStyle = pass === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.62)';
      b.lineWidth = pass === 0 ? 6 : 2;
      b.stroke();
    }
    // start and finish markers
    const [sx, sy] = this.map(S[0].x, S[0].z);
    b.fillStyle = '#7fe08a';
    b.beginPath(); b.arc(sx, sy, 4, 0, Math.PI * 2); b.fill();
    const [ex, ey] = this.map(S[S.length - 1].x, S[S.length - 1].z);
    b.fillStyle = '#ff5a3c';
    b.beginPath(); b.arc(ex, ey, 4, 0, Math.PI * 2); b.fill();
    this.mapBase = base;
    this.MW = MW; this.MH = MH;
    this.sections = SECTIONS;
  }

  setMode(text) {
    this.el.mode.textContent = text;
  }

  toast(msg) {
    const t = this.el.toast;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => t.classList.remove('show'), 2300);
  }

  set(key, el, value, isHtml = false) {
    if (this.cache[key] === value) return;
    this.cache[key] = value;
    if (isHtml) el.innerHTML = value; else el.textContent = value;
  }

  update(d) {
    // ---------- DOM ----------
    this.set('time', this.el.time, fmtTime(d.time));
    this.el.time.classList.toggle('best', !!d.best);
    this.set('sub', this.el.sub, d.sub || '');
    this.set('label', this.el.label, d.progressLabel || '');
    const pw = `${(clamp(d.progress, 0, 1) * 100).toFixed(1)}%`;
    if (this.cache.pw !== pw) {
      this.cache.pw = pw;
      this.el.fill.style.width = pw;
    }
    if (d.damage > 1) {
      this.el.damage.classList.remove('hidden');
      const dw = `${clamp(d.damage, 0, 100).toFixed(0)}%`;
      if (this.cache.dw !== dw) {
        this.cache.dw = dw;
        this.el.dbar.style.width = dw;
      }
    } else if (this.cache.dw !== '0%') {
      this.cache.dw = '0%';
      this.el.damage.classList.add('hidden');
    }

    this.drawGauge(d.speed, d.rpm, d.redline, d.gear, d.best);
    this.drawMap(d.player, d.dots || []);
  }

  drawGauge(speedKmh, rpm, redline, gear, best) {
    const c = this.g;
    const W = 230, H = 230;
    c.clearRect(0, 0, W, H);
    const cx = 115, cy = 120, R = 84;
    const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
    const maxV = 320;
    const span = a1 - a0;

    // backdrop
    c.beginPath();
    c.arc(cx, cy, R + 18, 0, Math.PI * 2);
    c.fillStyle = 'rgba(12,15,22,0.72)';
    c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.1)';
    c.lineWidth = 1.5;
    c.stroke();

    // rpm ring
    const rr = R + 10;
    c.beginPath();
    c.arc(cx, cy, rr, a0, a1);
    c.strokeStyle = 'rgba(255,255,255,0.1)';
    c.lineWidth = 5;
    c.lineCap = 'round';
    c.stroke();
    const rf = clamp(rpm / redline, 0, 1);
    if (rf > 0.005) {
      const grad = c.createLinearGradient(cx - rr, cy, cx + rr, cy);
      grad.addColorStop(0, '#ffd27a');
      grad.addColorStop(0.7, '#ff8a3c');
      grad.addColorStop(1, '#ff3b30');
      c.beginPath();
      c.arc(cx, cy, rr, a0, a0 + span * rf);
      c.strokeStyle = grad;
      c.lineWidth = 5;
      c.stroke();
    }

    // ticks + labels
    c.lineCap = 'butt';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (let v = 0; v <= maxV; v += 20) {
      const a = a0 + span * (v / maxV);
      const major = v % 40 === 0;
      const r1 = R;
      const r2 = R - (major ? 9 : 5);
      c.beginPath();
      c.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      c.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
      c.strokeStyle = major ? 'rgba(255,255,255,0.8)' : 'rgba(255,255,255,0.35)';
      c.lineWidth = major ? 2 : 1.2;
      c.stroke();
      if (major && v % 80 === 0) {
        c.fillStyle = 'rgba(255,255,255,0.62)';
        c.font = '600 10px system-ui, sans-serif';
        const rt = R - 21;
        c.fillText(String(v), cx + Math.cos(a) * rt, cy + Math.sin(a) * rt);
      }
    }

    // needle
    const na = a0 + span * clamp(speedKmh / maxV, 0, 1);
    c.beginPath();
    c.moveTo(cx - Math.cos(na) * 10, cy - Math.sin(na) * 10);
    c.lineTo(cx + Math.cos(na) * (R - 15), cy + Math.sin(na) * (R - 15));
    c.strokeStyle = '#ff5a3c';
    c.lineWidth = 3.5;
    c.lineCap = 'round';
    c.shadowColor = 'rgba(255,90,60,0.7)';
    c.shadowBlur = 10;
    c.stroke();
    c.shadowBlur = 0;

    // hub
    c.beginPath();
    c.arc(cx, cy, 7, 0, Math.PI * 2);
    c.fillStyle = '#1b1f27';
    c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.5)';
    c.lineWidth = 2;
    c.stroke();

    // gear badge
    c.fillStyle = 'rgba(255,255,255,0.1)';
    const gb = 24;
    c.beginPath();
    c.roundRect(cx - gb / 2, cy - 54, gb, 26, 7);
    c.fill();
    c.fillStyle = '#f3c46b';
    c.font = '800 17px system-ui, sans-serif';
    c.fillText(String(gear), cx, cy - 40);

    // digital speed
    c.fillStyle = '#ffffff';
    c.font = '800 42px system-ui, sans-serif';
    c.fillText(String(Math.round(speedKmh)), cx, cy + 38);
    c.fillStyle = 'rgba(255,255,255,0.55)';
    c.font = '600 11px system-ui, sans-serif';
    c.fillText('كم/س', cx, cy + 67);
  }

  drawMap(windowed, dots) {
    const c = this.m;
    c.clearRect(0, 0, this.MW, this.MH);
    c.drawImage(this.mapBase, 0, 0);

    // progress highlight up to player
    for (const d of dots) {
      const [px, py] = this.map(d.x, d.z);
      c.beginPath();
      c.arc(px, py, d.racer ? 4 : 3, 0, Math.PI * 2);
      c.fillStyle = d.racer ? '#ffb04d' : 'rgba(205,214,226,0.8)';
      c.fill();
    }
    if (windowed) {
      const [px, py] = this.map(windowed.x, windowed.z);
      c.save();
      c.translate(px, py);
      c.rotate(windowed.hd);
      c.beginPath();
      c.moveTo(0, -8);
      c.lineTo(5.5, 6);
      c.lineTo(0, 3);
      c.lineTo(-5.5, 6);
      c.closePath();
      c.fillStyle = '#ffffff';
      c.strokeStyle = 'rgba(0,0,0,0.6)';
      c.lineWidth = 1.5;
      c.fill();
      c.stroke();
      c.restore();
    }
  }
}
