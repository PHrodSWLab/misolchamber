import { getMaxPixelRatio } from '../webgl/disposeScene.js';

/**
 * Interactive 7-Realm atmospheric weather & light particle engine (ported & elevated from V1.1).
 * Supports snow, fireflies, feathers, embers, thorn shards, drifting pages, gold dust,
 * cursor breeze repulsion, Tone.js beat-energy surge, and smooth pause "world silence" damping.
 */
const WEATHER_PRESETS = [
  // [vx, vy, sway, size, count, color, additive]
  [10, 46, 18, 2.7, 145, '#eafcff', false],   // 01 北音雪原: snow
  [6, -10, 32, 2.4, 62, '#c8ffaa', true],     // 02 蒼林曠野: fireflies
  [16, 30, 48, 11.5, 30, '#fdf0d2', false],   // 03 飛影林丘: feathers
  [5, -58, 16, 2.5, 100, '#ff9a48', true],    // 04 燄獅高地: embers
  [-24, 14, 26, 5.2, 65, '#dfa4f5', false],   // 05 黑棘密境: thorn crystals
  [14, 18, 34, 12.5, 26, '#e6e4ff', false],   // 06 靜影書殿: drifting pages
  [24, -8, 10, 2.2, 96, '#ffe099', true],     // 07 龍吟天壇: gold dust
];

export class WeatherParticles {
  constructor(canvas, container, initialRealm = 0) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.container = container;
    this.realmIndex = initialRealm;
    this.shownRealm = -1;
    this.fade = 1;
    this.energy = 0;
    this.silence = 1;
    this.mx = -999;
    this.my = -999;
    this.particles = Array.from({ length: 150 }, () => ({
      x: Math.random(),
      y: Math.random(),
      z: 0.35 + Math.random() * 0.65,
      p: Math.random() * Math.PI * 2,
    }));
    this.forceSnow = false;

    container.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      const r = container.getBoundingClientRect();
      this.mx = e.clientX - r.left;
      this.my = e.clientY - r.top;
    });
    container.addEventListener('pointerleave', () => {
      this.mx = -999;
      this.my = -999;
    });
  }

  setRealm(index) {
    this.realmIndex = index;
  }

  pulse(strength = 1) {
    this.energy = Math.max(this.energy, strength);
  }

  render(timeSec, dt, silenceFactor = 1, audioEnergy = 0) {
    const cv = this.canvas;
    const ctx = this.ctx;
    if (!ctx) return;

    const W = cv.clientWidth;
    const H = cv.clientHeight;
    if (!W || !H) return;
    const dpr = getMaxPixelRatio(1.5);
    const targetW = Math.round(W * dpr);
    const targetH = Math.round(H * dpr);
    if (cv.width !== targetW || cv.height !== targetH) {
      cv.width = targetW;
      cv.height = targetH;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const i = this.forceSnow ? 0 : this.realmIndex;
    const [vx, vy, sway, size, count, color, additive] = WEATHER_PRESETS[i];

    if (i !== this.shownRealm) {
      this.shownRealm = i;
      this.fade = 0.05;
    }
    this.fade = Math.min(1, this.fade + dt * 1.15);
    this.energy *= Math.pow(0.08, dt);

    const activeEnergy = Math.max(this.energy, audioEnergy * 0.9);
    const motionScale = 0.14 + 0.86 * silenceFactor;
    const n = W < 720 ? count >> 1 : count;

    ctx.globalCompositeOperation = additive ? 'lighter' : 'source-over';
    ctx.fillStyle = color;

    const drawDot = (ax, ay, r) => {
      ctx.beginPath();
      ctx.arc(ax, ay, r, 0, Math.PI * 2);
      ctx.fill();
    };

    for (let j = 0; j < n; j++) {
      const q = this.particles[j];
      const spd = q.z * (1 + activeEnergy * 1.9) * motionScale * dt;
      q.x = (q.x + (vx * spd) / W + 1) % 1;
      q.y = (q.y + (vy * spd) / H + 1) % 1;

      const a = q.x * W + Math.sin(timeSec * 0.85 * motionScale + q.p) * sway * q.z;
      const b = q.y * H;

      // Subtle breeze repulsion away from pointer
      const dist = Math.hypot(a - this.mx, b - this.my);
      if (dist < 135 && dist > 1) {
        const f = ((135 - dist) / 135) * 210 * dt / dist;
        q.x += ((a - this.mx) * f) / W;
        q.y += ((b - this.my) * f) / H;
      }

      const r = size * q.z * (1 + activeEnergy * 0.55);
      let alpha = this.fade * (0.24 + 0.62 * q.z) * (0.55 + 0.45 * silenceFactor);

      if (i === 1 || i === 3 || i === 6) {
        alpha *= 0.52 + 0.48 * Math.sin(timeSec * (i === 3 ? 6.5 : 2.1) + q.p * 5);
      }
      ctx.globalAlpha = alpha;

      if (i === 0) {
        // Soft backlit snowfall with tiny bokeh halo on foreground flakes
        drawDot(a, b, r);
        if (q.z > 0.72) {
          ctx.globalAlpha = alpha * 0.22;
          drawDot(a, b, r * 2.9);
        }
      } else if (i === 1 || i === 3 || i === 6) {
        // Luminous fireflies / embers / gold dust with additive halo
        drawDot(a, b, r);
        ctx.globalAlpha = alpha * 0.16;
        drawDot(a, b, r * 4.5);
      } else {
        ctx.save();
        ctx.translate(a, b);
        ctx.rotate(i === 4 ? timeSec * 0.85 * motionScale + q.p : Math.sin(timeSec * 0.7 + q.p) * 0.68);
        ctx.beginPath();
        if (i === 2) {
          ctx.ellipse(0, 0, r * 1.5, r * 0.3, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillRect(-r * 2, -0.4, r * 3.5, 0.8);
        } else if (i === 4) {
          ctx.moveTo(0, -r * 1.7);
          ctx.lineTo(r * 0.44, 0);
          ctx.lineTo(0, r * 1.7);
          ctx.lineTo(-r * 0.44, 0);
          ctx.fill();
        } else {
          const w = r * Math.abs(Math.cos(timeSec * 1.3 + q.p)) + 1.2;
          ctx.globalAlpha = alpha * 0.52;
          ctx.fillRect(-w / 2, -r * 0.65, w, r * 1.3);
        }
        ctx.restore();
      }
    }

    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }
}
