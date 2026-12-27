import * as THREE from 'three';
import { disposeObject3D, getMaxPixelRatio } from './disposeScene.js';

const RING_VERT = `
varying vec3 vNormal;
varying vec3 vViewPos;
varying vec2 vUv;
varying vec3 vWorldPos;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(normalMatrix * normal);
  vec4 mv = viewMatrix * wp;
  vViewPos = mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`;

const RING_FRAG = `
precision highp float;
varying vec3 vNormal;
varying vec3 vViewPos;
varying vec2 vUv;
varying vec3 vWorldPos;

uniform float uChosen;
uniform float uHovered;
uniform float uTime;
uniform float uAudio;
uniform float uDynamic;
uniform float uVoiceBoost;
uniform vec3 uTint;

void main() {
  vec3 n = normalize(vNormal);
  vec3 v = normalize(-vViewPos);
  vec3 r = reflect(-v, n);

  float fresnel = pow(1.0 - max(0.0, dot(v, n)), 2.8);

  // Fine engraved horological graduation marks along the ring circumference
  float tickA = vUv.x * 168.0;
  float band = abs(vUv.y - 0.25);
  float fineTick = step(0.84, fract(tickA)) * step(band, 0.088);
  float majorTick = step(abs(fract(tickA / 7.0) - 0.5), 0.045) * step(band, 0.145);
  float groove = step(abs(band - 0.118), 0.012) + step(abs(band - 0.175), 0.008);
  float etch = min(1.0, fineTick * 0.85 + majorTick);

  // Anisotropic brushed antique brass grain
  float brushed = fract(sin(dot(floor(vUv * vec2(2600.0, 120.0)), vec2(12.9898, 78.233))) * 43758.5453);
  float sheen = 0.5 + 0.5 * sin(vUv.x * 24.0 + uTime * 0.45 + vWorldPos.y * 1.3);

  // Studio chiaroscuro key, fill, and rim lighting boosted smoothly during crescendo
  float dynLift = 0.86 + uDynamic * 0.44 + uVoiceBoost * 0.26;
  float key = pow(max(0.0, dot(r, normalize(vec3(-0.68, 0.82, 0.44)))), 18.0);
  float specTight = pow(max(0.0, dot(r, normalize(vec3(-0.45, 0.65, 0.65)))), 42.0);
  float strip = pow(1.0 - abs(r.x * 0.78 + r.y * 0.46), 14.0);
  float rimBack = pow(max(0.0, dot(r, normalize(vec3(0.95, -0.55, 0.48)))), 8.0);

  vec3 darkBronze = vec3(0.14, 0.072, 0.036);
  vec3 warmBrass = vec3(0.96, 0.77, 0.44);
  vec3 brightGold = vec3(1.0, 0.91, 0.68);

  float diffuseTerm = clamp(0.36 + 0.28 * n.y + 0.20 * r.y + 0.09 * brushed + 0.08 * sheen, 0.0, 1.0);
  vec3 col = mix(darkBronze, warmBrass, diffuseTerm) * dynLift;
  col += brightGold * (key * 1.15 + specTight * 1.2 + strip * 0.46 + rimBack * 0.72) * (0.9 + uDynamic * 0.35);
  col += mix(brightGold, uTint, 0.45 * (uChosen + uHovered * 0.5 + uVoiceBoost * 0.7)) * fresnel * (0.42 + uAudio * 0.24 + uVoiceBoost * 0.38);

  // Darken engraved recesses for real relief depth
  col *= 1.0 - 0.72 * etch;
  col *= 1.0 - 0.68 * min(1.0, groove);

  // Luminous celadon-enamel inlay channel glowing on active, hovered, or voice-driven ring
  float inlayMask = step(band, 0.025);
  float pulse = 0.82 + 0.18 * sin(uTime * 2.8 + vUv.x * 12.566);
  float inlayStrength = clamp(uChosen * (0.92 + uAudio * 0.45) * pulse + uHovered * 0.45 + uVoiceBoost * 0.85, 0.0, 1.35);
  vec3 inlayColor = mix(uTint * 1.12, vec3(0.56, 1.0, 0.90), uVoiceBoost * 0.55);
  col = mix(col, mix(inlayColor, vec3(1.0), 0.22), inlayMask * inlayStrength);

  gl_FragColor = vec4(col, 1.0);
}
`;

const CRYSTAL_VERT = `
varying vec3 vNormal;
varying vec3 vViewPos;
varying vec3 vLocalPos;
void main() {
  vLocalPos = position;
  vNormal = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewPos = mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`;

const CRYSTAL_FRAG = `
precision highp float;
varying vec3 vNormal;
varying vec3 vViewPos;
varying vec3 vLocalPos;

uniform vec3 uTint;
uniform float uTime;
uniform float uBurst;
uniform float uAudio;

void main() {
  vec3 n = normalize(vNormal);
  vec3 v = normalize(-vViewPos);
  float ndv = abs(dot(v, n));
  float fresnel = pow(1.0 - ndv, 2.2);

  // Subtle chromatic dispersion across crystal facets
  vec3 disp = vec3(
    sin(vLocalPos.y * 5.0 + uTime * 1.3 + 0.0),
    sin(vLocalPos.y * 5.0 + uTime * 1.3 + 1.8),
    sin(vLocalPos.y * 5.0 + uTime * 1.3 + 3.6)
  ) * 0.14;

  vec3 core = mix(uTint * 0.55, vec3(1.0, 0.98, 0.92), pow(ndv, 1.6));
  vec3 rim = mix(uTint, vec3(1.0), 0.45) * fresnel * (1.25 + uBurst * 0.8 + uAudio * 0.65);
  float facetSpec = pow(max(0.0, dot(reflect(-v, n), normalize(vec3(-0.6, 0.8, 0.5)))), 28.0);
  vec3 col = core + disp + rim + vec3(1.0, 0.97, 0.90) * facetSpec * 1.4;
  float alpha = clamp(0.76 + fresnel * 0.24, 0.0, 1.0);
  gl_FragColor = vec4(col, alpha);
}
`;

const DUST_VERT = `
attribute float aScale;
attribute float aPhase;
uniform float uTime;
uniform float uPixelRatio;
uniform float uAudio;
varying float vAlpha;
void main() {
  vec3 pos = position;
  pos.y += sin(uTime * 0.45 + aPhase) * 0.08;
  pos.x += cos(uTime * 0.35 + aPhase * 1.3) * 0.06;
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aScale * uPixelRatio * (38.0 / -mv.z) * (1.0 + uAudio * 0.35);
  vAlpha = (0.35 + 0.65 * (0.5 + 0.5 * sin(uTime * 1.6 + aPhase * 3.1)));
}
`;

const DUST_FRAG = `
precision highp float;
uniform vec3 uColor;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float glow = smoothstep(0.5, 0.02, d);
  gl_FragColor = vec4(mix(uColor, vec3(1.0, 0.97, 0.86), 0.42), glow * vAlpha * 0.82);
}
`;

export class ArmillarySphere {
  constructor(canvas, realms, onSelectRealm) {
    this.canvas = canvas;
    this.realms = realms;
    this.onSelectRealm = onSelectRealm;
    this.supported = false;
    this.disposed = false;
    this.activeIndex = 0;
    this.hoveredIndex = -1;
    this.mouse = { x: 0, y: 0 };
    this.dragOffset = { x: 0, y: 0 };
    this.dragVel = { x: 0, y: 0 };
    this.dragging = false;
    this.pointerDownPos = { x: 0, y: 0 };
    this.lastPointer = { x: 0, y: 0 };
    this.anim = { phase: 0, burst: 0 };
    this.size = 0;

    this.raycaster = new THREE.Raycaster();
    this.pointerNdc = new THREE.Vector2(99, 99);

    try {
      const ctx = canvas.getContext('webgl2', { alpha: true, antialias: true })
        || canvas.getContext('webgl', { alpha: true, antialias: true });
      if (!ctx) return;

      this.renderer = new THREE.WebGLRenderer({ canvas, context: ctx, alpha: true, antialias: true });
      this.renderer.setClearColor(0x000000, 0);
      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(35, 1, 0.1, 60);
      this.camera.position.z = 10.6;

      this.group = new THREE.Group();
      this.scene.add(this.group);

      this.targetHue = new THREE.Color(realms[0].accent);
      this.currentHue = new THREE.Color(realms[0].accent);

      // Soft ambient and key lights for faceted studs
      const keyLight = new THREE.DirectionalLight(0xfff1d4, 3.2);
      keyLight.position.set(-4.5, 6.5, 4);
      const rimLight = new THREE.DirectionalLight(0x95f0e5, 1.5);
      rimLight.position.set(5, -4, 2);
      const ambient = new THREE.AmbientLight(0x8fd2e0, 0.72);
      this.scene.add(keyLight, rimLight, ambient);

      // Outer graduated meridian dial with 168 brass ticks
      this.outerDial = new THREE.Group();
      const tickGeo = new THREE.BoxGeometry(0.012, 0.1, 0.014);
      const tickMat = new THREE.MeshBasicMaterial({ color: 0xedd29a, transparent: true, opacity: 0.72 });
      const ticks = new THREE.InstancedMesh(tickGeo, tickMat, 168);
      const mat4 = new THREE.Matrix4();
      const rot = new THREE.Matrix4();
      const trans = new THREE.Matrix4();
      const scale = new THREE.Matrix4();
      for (let i = 0; i < 168; i++) {
        const a = (Math.PI * 2 * i) / 168;
        const isMajor = i % 24 === 0;
        const isMid = i % 6 === 0;
        rot.makeRotationZ(a);
        trans.makeTranslation(0, 3.22, 0);
        scale.makeScale(isMajor ? 2.6 : 1, isMajor ? 2.2 : isMid ? 1.55 : 0.85, 1);
        mat4.copy(rot).multiply(trans).multiply(scale);
        ticks.setMatrixAt(i, mat4);
      }
      this.outerDial.add(ticks);

      // Hairline outer brass ring frame
      const outerFrame = new THREE.Mesh(
        new THREE.TorusGeometry(3.16, 0.013, 12, 180),
        new THREE.MeshBasicMaterial({ color: 0xd9ba80, transparent: true, opacity: 0.42 })
      );
      this.outerDial.add(outerFrame);
      this.group.add(this.outerDial);

      // Subtle diagonal polar axis needle
      const axisGeo = new THREE.CylinderGeometry(0.011, 0.011, 6.2, 8);
      const axisMat = new THREE.MeshBasicMaterial({ color: 0xe6c78c, transparent: true, opacity: 0.34 });
      this.axisRod = new THREE.Mesh(axisGeo, axisMat);
      this.axisRod.rotation.z = -0.39; // ~22.5° celestial tilt
      this.group.add(this.axisRod);

      // Build 7 engraved interlocking antique-bronze rings
      this.rings = [];
      this.ringUniforms = [];
      this.hitTargets = [];
      this.jewelMat = new THREE.MeshStandardMaterial({
        color: this.currentHue.clone(),
        emissive: this.currentHue.clone(),
        emissiveIntensity: 0.45,
        metalness: 0.42,
        roughness: 0.14,
        flatShading: true,
      });
      this.inactiveJewelMat = new THREE.MeshStandardMaterial({
        color: 0xeed199,
        emissive: 0x6f4b21,
        emissiveIntensity: 0.2,
        metalness: 0.72,
        roughness: 0.25,
        flatShading: true,
      });

      const baseTilts = [0.24, 0.54, 1.06, 0.80, 1.18, 0.65, 0.30];
      this.baseTilts = baseTilts;
      this.studMeshes = [];

      for (let j = 0; j < 7; j++) {
        const rad = 2.86 - j * 0.315;
        const pipe = j === 0 ? 0.105 : 0.072;
        const uniforms = {
          uChosen: { value: j === 0 ? 1 : 0 },
          uHovered: { value: 0 },
          uTime: { value: 0 },
          uAudio: { value: 0 },
          uDynamic: { value: 0.25 },
          uVoiceBoost: { value: 0 },
          uTint: { value: this.currentHue },
        };
        const mat = new THREE.ShaderMaterial({
          vertexShader: RING_VERT,
          fragmentShader: RING_FRAG,
          uniforms,
        });
        const ring = new THREE.Mesh(new THREE.TorusGeometry(rad, pipe, 26, 192), mat);
        ring.userData.realmIndex = j;
        this.group.add(ring);
        this.rings.push(ring);
        this.ringUniforms.push(uniforms);
        this.hitTargets.push(ring);

        // 7 jeweled rivets per ring
        const studs = new THREE.InstancedMesh(
          new THREE.OctahedronGeometry(j === 0 ? 0.118 : 0.095),
          j === 0 ? this.jewelMat : this.inactiveJewelMat,
          7
        );
        for (let i = 0; i < 7; i++) {
          const angle = (i * Math.PI * 2) / 7;
          const m = new THREE.Matrix4().makeTranslation(
            rad * Math.cos(angle),
            rad * Math.sin(angle),
            pipe * 0.72
          );
          studs.setMatrixAt(i, m);
        }
        ring.add(studs);
        this.studMeshes.push(studs);
      }

      // Inner delicate geodesic filigree cage around the crystal
      const cage = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.68, 0),
        new THREE.MeshBasicMaterial({ color: 0xebd09a, wireframe: true, transparent: true, opacity: 0.28 })
      );
      this.cage = cage;
      this.group.add(cage);

      // Center refractive resonance crystal
      this.crystalUniforms = {
        uTint: { value: this.currentHue },
        uTime: { value: 0 },
        uBurst: { value: 0 },
        uAudio: { value: 0 },
      };
      this.crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.46, 0),
        new THREE.ShaderMaterial({
          vertexShader: CRYSTAL_VERT,
          fragmentShader: CRYSTAL_FRAG,
          uniforms: this.crystalUniforms,
          transparent: true,
        })
      );
      this.group.add(this.crystal);

      // Soft core halo sprite behind crystal
      const haloCanvas = document.createElement('canvas');
      haloCanvas.width = 256;
      haloCanvas.height = 256;
      const hctx = haloCanvas.getContext('2d');
      const grad = hctx.createRadialGradient(128, 128, 0, 128, 128, 128);
      grad.addColorStop(0, 'rgba(255,255,255,0.85)');
      grad.addColorStop(0.28, 'rgba(255,255,255,0.32)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      hctx.fillStyle = grad;
      hctx.fillRect(0, 0, 256, 256);
      this.haloSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: new THREE.CanvasTexture(haloCanvas),
          color: this.currentHue.clone(),
          transparent: true,
          opacity: 0.55,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      this.haloSprite.scale.set(2.9, 2.9, 1);
      this.group.add(this.haloSprite);

      // 560 twinkling golden & celestial dust particles
      const count = 560;
      const positions = new Float32Array(count * 3);
      const scales = new Float32Array(count);
      const phases = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        const a = i * 2.3999632; // golden angle
        const r = 0.65 + 2.95 * ((i * 0.6180339) % 1);
        positions[i * 3] = Math.cos(a) * r;
        positions[i * 3 + 1] = Math.sin(a) * r;
        positions[i * 3 + 2] = Math.sin(i * 7.3) * 0.95;
        scales[i] = 0.7 + ((i * 1.37) % 1) * 1.85;
        phases[i] = (i * 0.71) % (Math.PI * 2);
      }
      const dustGeo = new THREE.BufferGeometry();
      dustGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      dustGeo.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
      dustGeo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
      this.dustUniforms = {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 1.75) },
        uAudio: { value: 0 },
        uColor: { value: this.currentHue },
      };
      this.dust = new THREE.Points(
        dustGeo,
        new THREE.ShaderMaterial({
          vertexShader: DUST_VERT,
          fragmentShader: DUST_FRAG,
          uniforms: this.dustUniforms,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      this.scene.add(this.dust);

      this.bindPointer();
      this.resize();
      this.supported = true;
    } catch (err) {
      console.warn('ArmillarySphere WebGL fallback:', err);
      this.supported = false;
    }
  }

  bindPointer() {
    const el = this.canvas;
    const updateNdc = (e) => {
      const r = el.getBoundingClientRect();
      this.pointerNdc.x = ((e.clientX - r.left) / r.width) * 2 - 1;
      this.pointerNdc.y = -((e.clientY - r.top) / r.height) * 2 + 1;
    };

    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      this.dragging = true;
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
      this.lastPointer = { x: e.clientX, y: e.clientY };
      el.setPointerCapture?.(e.pointerId);
      el.style.cursor = 'grabbing';
    });

    el.addEventListener('pointermove', (e) => {
      updateNdc(e);
      if (this.dragging) {
        const dx = e.clientX - this.lastPointer.x;
        const dy = e.clientY - this.lastPointer.y;
        this.dragOffset.y += dx * 0.0085;
        this.dragOffset.x += dy * 0.0065;
        this.dragOffset.x = Math.max(-0.85, Math.min(0.85, this.dragOffset.x));
        this.dragVel.y = dx * 0.0085;
        this.dragVel.x = dy * 0.0065;
        this.lastPointer = { x: e.clientX, y: e.clientY };
      } else {
        this.checkHover();
      }
    });

    const release = (e) => {
      if (!this.dragging) return;
      this.dragging = false;
      el.style.cursor = this.hoveredIndex >= 0 ? 'pointer' : 'grab';
      const moved = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
      if (moved < 6) {
        updateNdc(e);
        this.raycaster.setFromCamera(this.pointerNdc, this.camera);
        const hits = this.raycaster.intersectObjects(this.hitTargets, false);
        if (hits.length > 0) {
          const idx = hits[0].object.userData.realmIndex;
          if (typeof idx === 'number') this.onSelectRealm?.(idx);
        }
      }
    };

    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('pointerleave', () => {
      this.hoveredIndex = -1;
      if (!this.dragging) el.style.cursor = 'grab';
    });
  }

  checkHover() {
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.hitTargets, false);
    this.hoveredIndex = hits.length > 0 ? hits[0].object.userData.realmIndex : -1;
    if (!this.dragging) {
      this.canvas.style.cursor = this.hoveredIndex >= 0 ? 'pointer' : 'grab';
    }
  }

  setRealm(index) {
    this.activeIndex = index;
    this.targetHue.set(this.realms[index].accent);
    this.studMeshes.forEach((mesh, j) => {
      mesh.material = j === index ? this.jewelMat : this.inactiveJewelMat;
    });
  }

  setMouse(x, y) {
    this.mouse.x = x;
    this.mouse.y = y;
  }

  setScrollTilt(progress) {
    this.scrollTilt = progress;
  }

  resize() {
    if (!this.supported || this.disposed) return;
    const rect = this.canvas.parentElement?.getBoundingClientRect();
    const dpr = getMaxPixelRatio(1.75);
    const dim = Math.min(1100, Math.max(320, Math.round((rect?.width || 560) * dpr)));
    if (dim !== this.size) {
      this.renderer.setSize(dim, dim, false);
      this.dustUniforms.uPixelRatio.value = dpr;
      this.size = dim;
    }
  }

  render(time, audioEnergy = 0, beatProgress = 0, dynamicLevel = 0.25, silenceFactor = 1.0, voiceLevels = [0, 0, 0, 0]) {
    if (!this.supported || this.disposed) return;

    // Smooth internal simulation clock so pausing glides the armillary gently to silence without snapping
    const dt = this._lastTime === undefined ? 0.016 : Math.min(0.05, Math.max(0, time - this._lastTime));
    this._lastTime = time;
    this._simTime = (this._simTime || 0) + dt * (0.14 + 0.86 * silenceFactor);
    const st = this._simTime;

    // Map each orchestral voice to its resonant bronze rings:
    // Flute -> 0 & 6, Violin -> 1 & 4, Viola -> 2, Cello -> 3 & 5
    const [fl, vn, va, vc] = voiceLevels;
    const ringVoiceBoost = [fl, vn, va, vc, vn * 0.9, vc * 0.85, fl * 0.9];

    this.currentHue.lerp(this.targetHue, 0.065);
    this.jewelMat.color.copy(this.currentHue);
    this.jewelMat.emissive.copy(this.currentHue);
    this.jewelMat.emissiveIntensity = 0.42 + dynamicLevel * 0.45 + this.anim.burst * 0.65 + audioEnergy * 0.55;
    this.haloSprite.material.color.copy(this.currentHue);
    this.haloSprite.material.opacity = (0.34 + dynamicLevel * 0.28 + audioEnergy * 0.34 + this.anim.burst * 0.25) * (0.7 + 0.3 * silenceFactor);
    const hs = 2.45 + dynamicLevel * 0.55 + audioEnergy * 0.8 + this.anim.burst * 0.6;
    this.haloSprite.scale.set(hs, hs, 1);

    // Apply inertia when released
    if (!this.dragging) {
      this.dragOffset.y += this.dragVel.y;
      this.dragOffset.x += this.dragVel.x;
      this.dragVel.x *= 0.92;
      this.dragVel.y *= 0.92;
      this.dragOffset.x *= 0.992;
    }

    const scrollShift = (this.scrollTilt || 0) * 0.48;
    const idleFloat = Math.sin(st * 0.55) * 0.06;
    this.group.position.y = idleFloat;
    this.group.rotation.x = this.mouse.y * 0.38 + this.dragOffset.x + scrollShift;
    this.group.rotation.y = this.mouse.x * 0.44 + this.dragOffset.y + st * 0.065;
    this.group.rotation.z = this.anim.phase * 0.14 + beatProgress * 0.32;

    this.outerDial.rotation.z = -st * 0.04;
    this.dust.rotation.z = this.anim.phase * 0.48 + st * 0.03 + beatProgress * 0.5;
    this.dust.rotation.x = Math.sin(st * 0.2) * 0.12;

    this.cage.rotation.set(st * 0.22, -st * 0.34 + this.anim.phase * 0.4, 0.2);
    this.crystal.rotation.set(0.45 + st * 0.45 + beatProgress * 2.5, this.anim.phase + st * 0.72 + beatProgress * 4, 0.15);
    const pulse = 1 + audioEnergy * 0.28 + dynamicLevel * 0.12 + this.anim.burst * 0.32 + 0.06 * Math.sin(st * 2.4);
    this.crystal.scale.set(0.68 * pulse, 1.32 * pulse, 0.72 * pulse);

    this.crystalUniforms.uTime.value = st;
    this.crystalUniforms.uBurst.value = this.anim.burst;
    this.crystalUniforms.uAudio.value = audioEnergy;
    this.dustUniforms.uTime.value = st;
    this.dustUniforms.uAudio.value = audioEnergy + dynamicLevel * 0.22;

    this.rings.forEach((ring, j) => {
      ring.rotation.order = 'ZXY';
      const dir = j % 2 === 0 ? 1 : -1;
      const vBoost = ringVoiceBoost[j] || 0;
      const slowDrift = st * (0.045 + j * 0.011) * dir;
      ring.rotation.set(
        this.baseTilts[j] + this.anim.burst * 0.24 + vBoost * 0.16 + (j === this.activeIndex ? audioEnergy * 0.06 : 0),
        0.16 * Math.sin(j * 1.1 + st * 0.35 + beatProgress * 3.5) + vBoost * 0.14 * dir,
        j * 1.88 + this.anim.phase * (j % 2 ? 0.56 : -0.48) + slowDrift + beatProgress * 0.42 * dir + vBoost * 0.22 * dir
      );
      const u = this.ringUniforms[j];
      u.uChosen.value += ((j === this.activeIndex ? 1 : 0) - u.uChosen.value) * 0.12;
      u.uHovered.value += ((j === this.hoveredIndex ? 1 : 0) - u.uHovered.value) * 0.18;
      u.uTime.value = st;
      u.uAudio.value = audioEnergy;
      u.uDynamic.value += (dynamicLevel - u.uDynamic.value) * 0.08;
      u.uVoiceBoost.value += (vBoost - u.uVoiceBoost.value) * 0.16;
    });

    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.disposed = true;
    disposeObject3D(this.scene);
    this.renderer?.dispose();
  }
}
