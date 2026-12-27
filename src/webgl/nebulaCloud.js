import * as THREE from 'three';
import { disposeObject3D, getMaxPixelRatio, createFrameLimiter } from './disposeScene.js';

const STAR_VERT = `
attribute float aSize;
attribute float aSeed;
attribute vec3 aColor;
uniform float uTime;
uniform float uPixelRatio;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vColor = aColor;
  vec3 pos = position;
  pos.y += sin(uTime * 0.28 + aSeed * 6.283) * 0.04;
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  // Crisp, restrained star sizing (much less bloom / zero muddy fog)
  gl_PointSize = aSize * uPixelRatio * (11.5 / max(1.0, -mv.z));
  vAlpha = 0.45 + 0.55 * (0.5 + 0.5 * sin(uTime * (0.9 + aSeed * 1.4) + aSeed * 19.0));
}
`;

const STAR_FRAG = `
precision highp float;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  // Pin-sharp jewel core with restrained halo falloff
  float core = smoothstep(0.45, 0.0, d);
  float sharp = pow(core, 3.2);
  float sparkle = exp(-abs(c.x) * 18.0) * exp(-abs(c.y) * 5.0) + exp(-abs(c.y) * 18.0) * exp(-abs(c.x) * 5.0);
  float alpha = clamp(sharp + sparkle * 0.16, 0.0, 1.0) * vAlpha;
  gl_FragColor = vec4(vColor, alpha);
}
`;

/**
 * Refined Haute-Joaillerie 3D Constellation ("共鳴星群"):
 * - Fewer, pin-sharp jewel stars (620 crisp points instead of foggy clouds)
 * - Ultra-fine concentric gold astrolabe meridian rings & tick marks
 * - Faceted metallic crystal star beacons connected by luminous Bezier filaments
 * - Smooth drag-to-orbit inertia & crisp projected node buttons
 */
export class NebulaCloud3D {
  constructor(canvas, nodeLayer, nodes, onSelect) {
    this.canvas = canvas;
    this.nodeLayer = nodeLayer;
    this.nodes = nodes;
    this.onSelect = onSelect;
    this.supported = false;
    this.disposed = false;
    this.isActive = false;
    this.rafId = 0;
    this.rotY = 0;
    this.rotX = 0.24;
    this.velY = 0;
    this.velX = 0;
    this.dragging = false;
    this.lastPtr = { x: 0, y: 0 };
    this.activeId = null;
    this.labelEls = [];
    this.tetherLines = [];
    this.beacons = [];

    try {
      const ctx = canvas.getContext('webgl2', { alpha: true, antialias: true })
        || canvas.getContext('webgl', { alpha: true, antialias: true });
      if (!ctx) return;

      this.renderer = new THREE.WebGLRenderer({ canvas, context: ctx, alpha: true, antialias: true });
      this.renderer.setClearColor(0x000000, 0);
      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(40, 1.5, 0.1, 60);
      this.camera.position.z = 7.4;

      this.scene.add(new THREE.AmbientLight(0x88d4dc, 0.9));
      const key = new THREE.DirectionalLight(0xfff1d4, 2.5);
      key.position.set(-4, 5, 4);
      const rim = new THREE.DirectionalLight(0x8fffe4, 1.4);
      rim.position.set(4, -3, 2);
      this.scene.add(key, rim);

      this.root = new THREE.Group();
      this.scene.add(this.root);

      // 620 crisp pin-sharp celestial stars & slender spiral filament strands
      const count = 620;
      const positions = new Float32Array(count * 3);
      const colors = new Float32Array(count * 3);
      const sizes = new Float32Array(count);
      const seeds = new Float32Array(count);

      const cGold = new THREE.Color(0xf6dfad);
      const cJade = new THREE.Color(0x8fffe4);
      const cIvory = new THREE.Color(0xf5f0e6);
      const cTeal = new THREE.Color(0x5bbcb9);
      const tmp = new THREE.Color();

      for (let i = 0; i < count; i++) {
        if (i < 420) {
          // Slender galactic spiral arms
          const arm = i % 3;
          const r = 0.45 + Math.pow((i / 420), 0.78) * 3.85;
          const a = (arm * Math.PI * 2) / 3 + r * 1.1 + (Math.random() - 0.5) * 0.42;
          positions[i * 3] = Math.cos(a) * r;
          positions[i * 3 + 1] = (Math.random() - 0.5) * (0.42 + r * 0.08) + Math.sin(a * 2) * 0.14;
          positions[i * 3 + 2] = Math.sin(a) * r;
          tmp.copy(i % 4 === 0 ? cGold : i % 3 === 0 ? cJade : cTeal);
          sizes[i] = i % 15 === 0 ? 3.2 : 1.3 + Math.random() * 1.35;
        } else {
          // Wide crisp background celestial dome stars
          const u = Math.random() * 2 - 1;
          const theta = Math.random() * Math.PI * 2;
          const r = 2.6 + Math.random() * 2.4;
          const s = Math.sqrt(1 - u * u);
          positions[i * 3] = r * s * Math.cos(theta);
          positions[i * 3 + 1] = r * u * 0.75;
          positions[i * 3 + 2] = r * s * Math.sin(theta);
          tmp.copy(i % 2 === 0 ? cIvory : cGold);
          sizes[i] = 1.0 + Math.random() * 1.4;
        }
        colors[i * 3] = tmp.r;
        colors[i * 3 + 1] = tmp.g;
        colors[i * 3 + 2] = tmp.b;
        seeds[i] = Math.random();
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
      geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
      geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));

      this.nebulaUniforms = {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 1.75) },
      };
      this.root.add(
        new THREE.Points(
          geo,
          new THREE.ShaderMaterial({
            vertexShader: STAR_VERT,
            fragmentShader: STAR_FRAG,
            uniforms: this.nebulaUniforms,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          })
        )
      );

      // Ornate fine antique-gold astrolabe orbital rings + subtle dashed outer ring
      [
        { r: 2.95, rx: 1.24, rz: 0.22, op: 0.44, tube: 0.011 },
        { r: 2.35, rx: 0.78, rz: -0.72, op: 0.34, tube: 0.008 },
        { r: 3.45, rx: 1.48, rz: 0.58, op: 0.28, tube: 0.007 },
      ].forEach(({ r, rx, rz, op, tube }) => {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(r, tube, 10, 144),
          new THREE.MeshBasicMaterial({ color: 0xdec18e, transparent: true, opacity: op })
        );
        ring.rotation.set(rx, 0, rz);
        this.root.add(ring);
      });

      // Fine outer ecliptic degree ticks
      const tickGeo = new THREE.BoxGeometry(0.012, 0.09, 0.01);
      const tickMat = new THREE.MeshBasicMaterial({ color: 0xebd09a, transparent: true, opacity: 0.45 });
      const ticks = new THREE.InstancedMesh(tickGeo, tickMat, 72);
      const m4 = new THREE.Matrix4();
      for (let i = 0; i < 72; i++) {
        const a = (i * Math.PI * 2) / 72;
        m4.makeRotationZ(a).multiply(new THREE.Matrix4().makeTranslation(0, 3.45, 0)).multiply(new THREE.Matrix4().makeScale(1, i % 6 === 0 ? 1.9 : 0.9, 1));
        ticks.setMatrixAt(i, m4);
      }
      ticks.rotation.set(1.48, 0, 0.58);
      this.root.add(ticks);

      // Restrained delicate central glow (no muddy bloom!)
      const hCanvas = document.createElement('canvas');
      hCanvas.width = 128;
      hCanvas.height = 128;
      const hctx = hCanvas.getContext('2d');
      const g = hctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, 'rgba(255,244,214,0.68)');
      g.addColorStop(0.22, 'rgba(143,255,228,0.18)');
      g.addColorStop(1, 'rgba(16,51,66,0)');
      hctx.fillStyle = g;
      hctx.fillRect(0, 0, 128, 128);
      const coreSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: new THREE.CanvasTexture(hCanvas),
          transparent: true,
          opacity: 0.55,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      coreSprite.scale.set(1.45, 1.45, 1);
      this.root.add(coreSprite);

      // Faceted crystalline star beacons & double orbital filaments
      const hubPos = new THREE.Vector3(...nodes[0].pos3d);
      nodes.forEach((n, idx) => {
        const p = new THREE.Vector3(...n.pos3d);
        const beaconGroup = new THREE.Group();
        beaconGroup.position.copy(p);

        const gemMat = new THREE.MeshStandardMaterial({
          color: n.primary ? 0xffe4aa : 0xe9d4a6,
          emissive: n.primary ? 0x997434 : 0x385e5a,
          emissiveIntensity: n.primary ? 0.55 : 0.3,
          metalness: 0.55,
          roughness: 0.16,
          flatShading: true,
        });
        const gem = new THREE.Mesh(new THREE.OctahedronGeometry(n.primary ? 0.24 : 0.145, 0), gemMat);
        beaconGroup.add(gem);

        // Delicate collar ring around each beacon
        const collar = new THREE.Mesh(
          new THREE.TorusGeometry(n.primary ? 0.42 : 0.24, 0.008, 8, 48),
          new THREE.MeshBasicMaterial({ color: n.primary ? 0xf2d79c : 0x9bf5f4, transparent: true, opacity: 0.58 })
        );
        collar.rotation.x = Math.PI * 0.38;
        beaconGroup.add(collar);

        this.root.add(beaconGroup);
        this.beacons.push({ group: beaconGroup, gem, mat: gemMat, collar });

        if (idx > 0) {
          const mid = hubPos.clone().add(p).multiplyScalar(0.5);
          mid.y += 0.35;
          const curve = new THREE.QuadraticBezierCurve3(hubPos, mid, p);
          const lGeo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(42));
          const lMat = new THREE.LineBasicMaterial({ color: 0xe6c88d, transparent: true, opacity: 0.52 });
          const line = new THREE.Line(lGeo, lMat);
          this.root.add(line);
          this.tetherLines.push({ id: n.id, mat: lMat });
        }
      });

      this.buildOverlayButtons();
      this.bindPointer();
      this.resize();
      this.supported = true;
    } catch (err) {
      console.warn('NebulaCloud3D fallback:', err);
      this.supported = false;
    }
  }

  buildOverlayButtons() {
    if (!this.nodeLayer) return;
    this.nodeLayer.innerHTML = '';
    this.labelEls = this.nodes.map((n) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nebula-node-btn' + (n.primary ? ' is-primary' : '');
      btn.textContent = n.name;
      btn.addEventListener('click', () => this.selectNode(n));
      btn.addEventListener('pointerenter', () => this.highlightTether(n.id, true));
      btn.addEventListener('pointerleave', () => this.highlightTether(n.id, false));
      this.nodeLayer.appendChild(btn);
      return { id: n.id, el: btn };
    });
  }

  highlightTether(id, on) {
    this.tetherLines.forEach((t) => {
      if (t.id === id) {
        t.mat.color.setHex(on || this.activeId === id ? 0x8fffe4 : 0xe6c88d);
        t.mat.opacity = on || this.activeId === id ? 0.96 : 0.52;
      }
    });
  }

  selectNode(node) {
    this.activeId = node.id;
    this.labelEls.forEach((item) => item.el.classList.toggle('active', item.id === node.id));
    this.beacons.forEach((b, i) => {
      const active = this.nodes[i].id === node.id;
      b.mat.color.setHex(active ? 0x8fffe4 : this.nodes[i].primary ? 0xffe4aa : 0xe9d4a6);
      b.mat.emissiveIntensity = active ? 0.78 : this.nodes[i].primary ? 0.55 : 0.3;
    });
    this.tetherLines.forEach((t) => {
      const on = t.id === node.id;
      t.mat.color.setHex(on ? 0x8fffe4 : 0xe6c88d);
      t.mat.opacity = on ? 0.96 : 0.52;
    });
    this.onSelect?.(node);
  }

  bindPointer() {
    const el = this.canvas;
    el.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.lastPtr = { x: e.clientX, y: e.clientY };
      el.setPointerCapture?.(e.pointerId);
      el.style.cursor = 'grabbing';
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastPtr.x;
      const dy = e.clientY - this.lastPtr.y;
      this.rotY += dx * 0.0065;
      this.rotX = Math.max(-0.75, Math.min(0.75, this.rotX + dy * 0.005));
      this.velY = dx * 0.003;
      this.velX = dy * 0.002;
      this.lastPtr = { x: e.clientX, y: e.clientY };
    });
    const up = () => {
      this.dragging = false;
      el.style.cursor = 'grab';
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }

  resize() {
    if (!this.supported || this.disposed) return;
    const parent = this.canvas.parentElement;
    const w = Math.max(260, parent?.clientWidth || 560);
    const h = Math.max(240, parent?.clientHeight || 380);
    const dpr = getMaxPixelRatio(1.75);
    this.renderer.setSize(Math.round(w * dpr), Math.round(h * dpr), false);
    const aspect = w / h;
    this.camera.aspect = aspect;
    this.camera.fov = aspect < 1.25 ? 54 : 44;
    this.camera.position.z = aspect < 1.25 ? 9.2 : 7.8;
    this.camera.updateProjectionMatrix();
    this.nebulaUniforms.uPixelRatio.value = dpr;
  }

  start() {
    if (this.isActive || !this.supported) return;
    this.isActive = true;
    const projVec = new THREE.Vector3();
    const shouldRender = createFrameLimiter(30);
    const render = (ms) => {
      if (!this.isActive || this.disposed) return;
      if (!shouldRender(ms)) {
        this.rafId = requestAnimationFrame(render);
        return;
      }
      const t = ms * 0.001;
      this.nebulaUniforms.uTime.value = t;
      if (!this.dragging) {
        this.rotY += this.velY + 0.0016;
        this.rotX = Math.max(-0.75, Math.min(0.75, this.rotX + this.velX));
        this.velY *= 0.94;
        this.velX *= 0.94;
      }
      this.root.rotation.y = this.rotY;
      this.root.rotation.x = this.rotX;
      this.root.updateMatrixWorld();

      const cw = this.canvas.clientWidth;
      const ch = this.canvas.clientHeight;
      this.beacons.forEach((b, i) => {
        b.gem.rotation.y = t * 0.6 + i;
        b.gem.rotation.x = t * 0.3;
        b.collar.rotation.z = -t * 0.4 + i;
        b.group.getWorldPosition(projVec);
        projVec.project(this.camera);
        if (this.labelEls[i] && cw > 0 && ch > 0) {
          const btnEl = this.labelEls[i].el;
          const halfW = (btnEl.offsetWidth || 56) * 0.5 + 10;
          const rawLx = (projVec.x * 0.5 + 0.5) * cw;
          const rawLy = (-projVec.y * 0.5 + 0.5) * ch + (i === 0 ? 28 : 20);
          const lx = Math.max(halfW, Math.min(cw - halfW, rawLx));
          const ly = Math.max(10, Math.min(ch - 52, rawLy));
          btnEl.style.transform = `translate(${lx.toFixed(1)}px, ${ly.toFixed(1)}px) translate(-50%, 0)`;
          btnEl.style.opacity = projVec.z < 1 ? '1' : '0';
        }
      });

      this.renderer.render(this.scene, this.camera);
      this.rafId = requestAnimationFrame(render);
    };
    this.rafId = requestAnimationFrame(render);
  }

  stop() {
    this.isActive = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  dispose() {
    this.stop();
    this.disposed = true;
    disposeObject3D(this.scene);
    this.renderer?.dispose();
  }
}
