import * as THREE from 'three';
import { disposeObject3D, getMaxPixelRatio } from './disposeScene.js';

const VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const FRAG = `
precision highp float;
varying vec2 vUv;

uniform float uTime;
uniform vec2 uResolution;
uniform vec2 uMouse;
uniform float uAudio;
uniform float uBurst;
uniform float uDynamic;
uniform vec3 uDeep;
uniform vec3 uHorizon;
uniform vec3 uAccent;
uniform float uRealmSeed;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = rot * p * 2.02 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

float ridgeLine(float x, float seed, float freq, float amp) {
  float n = fbm(vec2(x * freq + seed, seed * 0.37));
  float n2 = fbm(vec2(x * freq * 2.15 + seed * 1.4, seed * 0.83));
  return (n * 0.72 + n2 * 0.28) * amp;
}

void main() {
  vec2 uv = vUv;
  float aspect = uResolution.x / max(1.0, uResolution.y);
  vec2 p = vec2((uv.x - 0.5) * aspect, uv.y - 0.5);

  // Focal celestial center positioned behind the right-side armillary sphere
  vec2 center = vec2(aspect > 0.9 ? aspect * 0.22 : 0.0, aspect > 0.9 ? 0.04 : 0.14);
  center += uMouse * vec2(0.045, 0.032);
  float dist = length(p - center);

  // Sky base gradient
  vec3 col = mix(uDeep * 0.92, uHorizon * 0.58, smoothstep(0.0, 0.95, 1.0 - uv.y));
  col = mix(col, uDeep * 0.55, smoothstep(0.45, 1.0, uv.y));

  // Volumetric celestial halo behind the armillary (brightens gently during crescendos)
  float halo = exp(-dist * 2.35) * (0.36 + uDynamic * 0.28 + uAudio * 0.22 + uBurst * 0.25);
  float haloWide = exp(-dist * 1.15) * (0.24 + uDynamic * 0.14);
  col += mix(uHorizon, uAccent, 0.52) * haloWide;
  col += uAccent * halo * 0.62;

  // Undulating aurora ribbons sweeping across upper night sky
  float auroraCoord = p.x * 1.25 + uRealmSeed * 0.9;
  float wave1 = sin(auroraCoord * 1.8 + uTime * 0.16) * 0.08 + fbm(vec2(auroraCoord * 0.9, uTime * 0.08 + uRealmSeed)) * 0.14;
  float band1 = exp(-abs(p.y - 0.18 - wave1) * 7.5) * smoothstep(-0.2, 0.85, uv.x + 0.1);
  float curtain = fbm(vec2(p.x * 3.8 + uTime * 0.05, p.y * 0.65 - uTime * 0.04 + uRealmSeed));
  col += mix(uHorizon, uAccent, 0.72) * band1 * curtain * (0.28 + uDynamic * 0.18 + uAudio * 0.18);

  // Delicate starfield with parallax twinkle
  vec2 starGrid = (uv + uMouse * 0.008) * vec2(aspect * 95.0, 95.0);
  vec2 starCell = floor(starGrid);
  vec2 starLocal = fract(starGrid) - 0.5;
  float rnd = hash(starCell + uRealmSeed * 3.17);
  if (rnd > 0.935) {
    vec2 jitter = (vec2(hash(starCell * 1.3), hash(starCell * 2.1)) - 0.5) * 0.62;
    float d = length(starLocal - jitter);
    float twinkle = 0.55 + 0.45 * sin(uTime * (1.2 + rnd * 3.0) + rnd * 62.8);
    float starBright = smoothstep(0.085, 0.0, d) * twinkle * smoothstep(0.18, 0.72, uv.y);
    col += mix(vec3(0.96, 0.90, 0.78), uAccent, 0.25) * starBright * 0.95;
  }

  // Secondary micro stars
  vec2 sg2 = (uv + uMouse * 0.004) * vec2(aspect * 180.0, 180.0);
  vec2 sc2 = floor(sg2);
  float r2 = hash(sc2 + 19.7 + uRealmSeed);
  if (r2 > 0.968) {
    float d2 = length(fract(sg2) - 0.5);
    col += vec3(0.95, 0.91, 0.80) * smoothstep(0.12, 0.0, d2) * 0.42 * smoothstep(0.12, 0.85, uv.y);
  }

  // Multi-layered poetic mountain ridges with atmospheric mist & rim-light
  float layers = 5.0;
  for (float i = 0.0; i < 5.0; i++) {
    float depth = i / (layers - 1.0);
    float baseH = 0.36 - depth * 0.072;
    float px = p.x + uMouse.x * (0.015 + depth * 0.032) + i * 2.17;
    float ridge = baseH + ridgeLine(px, uRealmSeed + i * 4.3, 1.35 + i * 0.55, 0.24 - depth * 0.025);
    // Gently dip ridge right behind focal center so the armillary floats over a valley
    ridge -= exp(-pow((p.x - center.x) * 1.45, 2.0)) * (0.075 * (1.0 - depth * 0.5));
    float mask = smoothstep(ridge + 0.004, ridge - 0.002, uv.y);
    // Rim highlight near ridge crest
    float crest = smoothstep(0.018, 0.0, abs(uv.y - ridge)) * smoothstep(0.85, 0.1, dist);
    float mist = fbm(vec2(px * 1.8 - uTime * 0.018 * (i + 1.0), uv.y * 5.0 + i * 2.0));
    vec3 ridgeColor = mix(uHorizon * 0.34, uDeep * 0.52, depth * 0.82);
    ridgeColor = mix(ridgeColor, uDeep * 0.42, smoothstep(ridge, 0.0, uv.y) * 0.65);
    col = mix(col, ridgeColor + uAccent * crest * 0.22 * (1.0 - depth * 0.55), mask);
    // Silky mist drifting between ridges
    col += mix(uHorizon, uAccent, 0.35) * smoothstep(ridge - 0.02, ridge + 0.04, uv.y) * exp(-abs(uv.y - ridge) * 11.0) * mist * 0.08 * (1.0 - depth * 0.3);
  }

  // Soft left-side editorial vignette for crisp typography contrast
  float leftScrim = aspect > 0.85 ? smoothstep(0.68, 0.08, uv.x) * 0.58 : 0.0;
  col = mix(col, uDeep * 0.48, leftScrim);

  // Subtle bottom seamless fade into page ground
  col = mix(uDeep * 0.78, col, smoothstep(0.0, 0.22, uv.y));

  // Fine film grain to avoid banding
  float grain = (hash(gl_FragCoord.xy + fract(uTime) * 13.7) - 0.5) * 0.018;
  col += grain;

  gl_FragColor = vec4(col, 1.0);
}
`;

export class RealmBackdrop {
  constructor(canvas, initialRealm) {
    this.canvas = canvas;
    this.supported = false;
    this.disposed = false;
    this.mouse = new THREE.Vector2(0, 0);
    this.targetMouse = new THREE.Vector2(0, 0);
    this.targetDeep = new THREE.Color(initialRealm.deep);
    this.targetHorizon = new THREE.Color(initialRealm.horizon);
    this.targetAccent = new THREE.Color(initialRealm.accent);
    this.seed = 1.0;
    this.targetSeed = 1.0;

    try {
      const ctx = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' })
        || canvas.getContext('webgl', { antialias: false, alpha: false });
      if (!ctx) return;

      this.renderer = new THREE.WebGLRenderer({ canvas, context: ctx, antialias: false, alpha: false });
      this.renderer.setPixelRatio(getMaxPixelRatio(1.5));
      this.scene = new THREE.Scene();
      this.camera = new THREE.Camera();

      this.uniforms = {
        uTime: { value: 0 },
        uResolution: { value: new THREE.Vector2(1, 1) },
        uMouse: { value: new THREE.Vector2(0, 0) },
        uAudio: { value: 0 },
        uBurst: { value: 0 },
        uDynamic: { value: 0.25 },
        uDeep: { value: new THREE.Color(initialRealm.deep) },
        uHorizon: { value: new THREE.Color(initialRealm.horizon) },
        uAccent: { value: new THREE.Color(initialRealm.accent) },
        uRealmSeed: { value: 1.0 },
      };

      const geo = new THREE.PlaneGeometry(2, 2);
      const mat = new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        uniforms: this.uniforms,
        depthTest: false,
        depthWrite: false,
      });
      this.scene.add(new THREE.Mesh(geo, mat));
      this.supported = true;
      this.resize();
    } catch (err) {
      console.warn('RealmBackdrop GLSL fallback:', err);
      this.supported = false;
    }
  }

  setRealm(realm, index) {
    this.targetDeep.set(realm.deep);
    this.targetHorizon.set(realm.horizon);
    this.targetAccent.set(realm.accent);
    this.targetSeed = 1.0 + index * 3.17;
  }

  setMouse(x, y) {
    this.targetMouse.set(x, y);
  }

  resize() {
    if (!this.supported || this.disposed) return;
    const rect = this.canvas.parentElement?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    const dpr = getMaxPixelRatio(1.5);
    const w = Math.round(rect.width * dpr);
    const h = Math.round(rect.height * dpr);
    this.renderer.setSize(w, h, false);
    this.uniforms.uResolution.value.set(w, h);
  }

  render(time, audioEnergy = 0, burst = 0, dynamicLevel = 0.25, silenceFactor = 1.0) {
    if (!this.supported || this.disposed) return;
    const dt = this._lastTime === undefined ? 0.016 : Math.min(0.05, Math.max(0, time - this._lastTime));
    this._lastTime = time;
    this._simTime = (this._simTime || 0) + dt * (0.18 + 0.82 * silenceFactor);

    this.mouse.lerp(this.targetMouse, 0.055);
    this.uniforms.uTime.value = this._simTime;
    this.uniforms.uMouse.value.copy(this.mouse);
    this.uniforms.uAudio.value = audioEnergy;
    this.uniforms.uBurst.value = burst;
    this.uniforms.uDynamic.value += (dynamicLevel - this.uniforms.uDynamic.value) * 0.06;
    this.uniforms.uDeep.value.lerp(this.targetDeep, 0.045);
    this.uniforms.uHorizon.value.lerp(this.targetHorizon, 0.045);
    this.uniforms.uAccent.value.lerp(this.targetAccent, 0.045);
    this.seed += (this.targetSeed - this.seed) * 0.035;
    this.uniforms.uRealmSeed.value = this.seed;
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.disposed = true;
    disposeObject3D(this.scene);
    this.renderer?.dispose();
  }
}
