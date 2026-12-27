import * as THREE from 'three';
import gsap from 'gsap';
import { disposeObject3D, getMaxPixelRatio, createFrameLimiter } from './disposeScene.js';

/**
 * Helper to create a clean beveled 3D extruded arc-wedge sector
 * (inspired by architectural seating block diagrams, rendered in MISOL luxury tones).
 */
function createWedgeGeometry(innerR, outerR, startAngle, endAngle, height, bevel = 0.045) {
  const shape = new THREE.Shape();
  const segs = 36;
  for (let i = 0; i <= segs; i++) {
    const a = startAngle + ((endAngle - startAngle) * i) / segs;
    const x = Math.cos(a) * outerR;
    const y = Math.sin(a) * outerR;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  for (let i = segs; i >= 0; i--) {
    const a = startAngle + ((endAngle - startAngle) * i) / segs;
    shape.lineTo(Math.cos(a) * innerR, Math.sin(a) * innerR);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: bevel,
    bevelThickness: bevel,
  });
  // Lay flat on XZ plane curving behind the stage (negative Z)
  geo.rotateX(-Math.PI / 2);
  return geo;
}

/**
 * Clean, sculptural architectural 3D Orchestral Seating Model:
 * - Minimalist semicircular stage apron with subtle concentric grooves
 * - Bold beveled color-coded arc-wedge blocks for Conductor, Flute, Violin, Viola, Cello
 * - Quiet translucent architectural outer gallery blocks framing the hall silhouette
 * - Click / raycast to lift block & audition real smplr sampled note
 */
export class OrchestraStage3D {
  constructor(canvas, labelLayer, voices, onSelect) {
    this.canvas = canvas;
    this.labelLayer = labelLayer;
    this.voices = voices;
    this.onSelect = onSelect;
    this.supported = false;
    this.disposed = false;
    this.activeIndex = 0;
    this.isActive = false;
    this.rafId = 0;
    this.camYaw = 0.14;
    this.camPitch = 0.62;
    this.camDist = 9.8;
    this.dragging = false;
    this.lastPtr = { x: 0, y: 0 };
    this.raycaster = new THREE.Raycaster();
    this.ptrNdc = new THREE.Vector2(99, 99);
    this.blocks = [];
    this.hitMeshes = [];
    this.labelEls = [];
    this.labelAnchors = [];

    try {
      const ctx = canvas.getContext('webgl2', { alpha: true, antialias: true })
        || canvas.getContext('webgl', { alpha: true, antialias: true });
      if (!ctx) return;

      this.renderer = new THREE.WebGLRenderer({ canvas, context: ctx, alpha: true, antialias: true });
      this.renderer.setClearColor(0x000000, 0);
      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(34, 1.45, 0.1, 60);

      this.root = new THREE.Group();
      this.root.position.set(0, -0.45, 0.8);
      this.scene.add(this.root);

      // Clean architectural studio lighting
      this.scene.add(new THREE.AmbientLight(0x52737c, 1.05));
      const key = new THREE.DirectionalLight(0xfff1d8, 2.2);
      key.position.set(-4.5, 9, 5.5);
      const fill = new THREE.DirectionalLight(0x88e6d8, 0.9);
      fill.position.set(6, 5, -3);
      const back = new THREE.DirectionalLight(0xd9b677, 0.65);
      back.position.set(0, 4, -8);
      this.scene.add(key, fill, back);

      // Front semicircular dark slate/oak STAGE apron
      const apronShape = new THREE.Shape();
      apronShape.absarc(0, 0, 1.88, Math.PI, 0, true);
      apronShape.lineTo(1.88, -0.35);
      apronShape.lineTo(-1.88, -0.35);
      apronShape.closePath();
      const apronGeo = new THREE.ExtrudeGeometry(apronShape, {
        depth: 0.18,
        bevelEnabled: true,
        bevelSize: 0.03,
        bevelThickness: 0.03,
        bevelSegments: 2,
      });
      apronGeo.rotateX(-Math.PI / 2);
      const apron = new THREE.Mesh(
        apronGeo,
        new THREE.MeshStandardMaterial({ color: 0x0e232e, roughness: 0.55, metalness: 0.25 })
      );
      this.root.add(apron);

      // Subtle brass stage trim arc
      const stageTrim = new THREE.Mesh(
        new THREE.TorusGeometry(1.88, 0.02, 10, 64, Math.PI),
        new THREE.MeshStandardMaterial({ color: 0xdec18e, roughness: 0.35, metalness: 0.78 })
      );
      stageTrim.rotation.x = Math.PI / 2;
      stageTrim.rotation.z = Math.PI;
      stageTrim.position.y = 0.22;
      this.root.add(stageTrim);

      // Quiet architectural outer balcony/hall silhouette blocks (like reference image_2 flanking blocks)
      const hallMat = new THREE.MeshStandardMaterial({
        color: 0x102833,
        roughness: 0.62,
        metalness: 0.18,
        transparent: true,
        opacity: 0.58,
      });
      [
        { r1: 3.72, r2: 4.55, a1: 2.38, a2: 3.06, h: 1.45 }, // outer left gallery
        { r1: 3.72, r2: 4.65, a1: 1.88, a2: 2.32, h: 1.78 }, // mid-left gallery
        { r1: 3.85, r2: 4.75, a1: 1.15, a2: 1.82, h: 1.98 }, // rear upper gallery
        { r1: 3.72, r2: 4.55, a1: 0.08, a2: 0.72, h: 1.38 }, // outer right gallery
      ].forEach((b) => {
        const mesh = new THREE.Mesh(createWedgeGeometry(b.r1, b.r2, b.a1, b.a2, b.h, 0.03), hallMat);
        mesh.position.y = 0.0;
        this.root.add(mesh);
      });

      // Curated museum palette for the 5 sculptural voice wedges:
      // 0: Conductor, 1: Flute, 2: Violin, 3: Viola, 4: Cello
      const defs = [
        { type: 'circle', r: 0.58, h: 0.36, y: 0.18, x: 0, z: -0.65, color: 0xdec18e, emissive: 0x6b4e23, labelY: 0.92 },
        { type: 'wedge', r1: 2.75, r2: 3.62, a1: 1.12, a2: 2.02, h: 1.28, y: 0.0, color: 0x7fd8ce, emissive: 0x1c5956, labelY: 1.75 }, // Flute (rear center high tier)
        { type: 'wedge', r1: 1.98, r2: 3.25, a1: 2.08, a2: 3.04, h: 0.78, y: 0.0, color: 0xdcb975, emissive: 0x5c461b, labelY: 1.32 }, // Violin (left sweeping tier)
        { type: 'wedge', r1: 1.98, r2: 2.68, a1: 1.14, a2: 2.00, h: 0.88, y: 0.0, color: 0x5ca49b, emissive: 0x194742, labelY: 1.38 }, // Viola (center inner tier)
        { type: 'wedge', r1: 1.98, r2: 3.25, a1: 0.10, a2: 1.06, h: 0.78, y: 0.0, color: 0xb97b50, emissive: 0x4f2c17, labelY: 1.32 }, // Cello (right sweeping tier)
      ];

      defs.forEach((d, idx) => {
        let geo;
        let anchor;
        if (d.type === 'circle') {
          geo = new THREE.CylinderGeometry(d.r, d.r + 0.05, d.h, 40);
          anchor = new THREE.Vector3(d.x, d.y + d.labelY, d.z);
        } else {
          geo = createWedgeGeometry(d.r1, d.r2, d.a1, d.a2, d.h, 0.045);
          const midA = (d.a1 + d.a2) * 0.5;
          const midR = (d.r1 + d.r2) * 0.5;
          anchor = new THREE.Vector3(Math.cos(midA) * midR, d.labelY, -Math.sin(midA) * midR);
        }

        const mat = new THREE.MeshStandardMaterial({
          color: d.color,
          emissive: d.emissive,
          emissiveIntensity: idx === 0 ? 0.52 : 0.18,
          roughness: 0.36,
          metalness: 0.32,
        });
        const mesh = new THREE.Mesh(geo, mat);
        if (d.type === 'circle') {
          mesh.position.set(d.x, d.y + d.h * 0.5, d.z);
        } else {
          mesh.position.y = d.y;
        }
        mesh.userData.voiceIndex = idx;
        mesh.userData.baseY = mesh.position.y;
        mesh.userData.baseEmissive = d.emissive;

        // Subtle crisp wireframe edge overlay for architectural precision
        const edges = new THREE.EdgesGeometry(geo, 28);
        const edgeMat = new THREE.LineBasicMaterial({ color: 0xf4e4c2, transparent: true, opacity: 0.24 });
        mesh.add(new THREE.LineSegments(edges, edgeMat));

        this.root.add(mesh);
        this.blocks.push({ mesh, mat, edgeMat, baseY: mesh.position.y });
        this.hitMeshes.push(mesh);
        this.labelAnchors.push(anchor);
      });

      this.buildOverlayLabels();
      this.bindPointer();
      this.resize();
      this.supported = true;
    } catch (err) {
      console.warn('OrchestraStage3D fallback:', err);
      this.supported = false;
    }
  }

  buildOverlayLabels() {
    if (!this.labelLayer) return;
    this.labelLayer.innerHTML = '';
    this.labelEls = this.voices.map((v, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'stage3d-label' + (idx === 0 ? ' active' : '');
      const titleEl = document.createElement('span');
      titleEl.textContent = v.name;
      btn.appendChild(titleEl);
      if (idx > 0) {
        const subEl = document.createElement('small');
        subEl.textContent = v.latin;
        btn.appendChild(subEl);
      }
      btn.addEventListener('click', () => this.onSelect?.(idx, idx > 0));
      this.labelLayer.appendChild(btn);
      return btn;
    });
  }

  bindPointer() {
    const el = this.canvas;
    const updateNdc = (e) => {
      const r = el.getBoundingClientRect();
      this.ptrNdc.x = ((e.clientX - r.left) / r.width) * 2 - 1;
      this.ptrNdc.y = -((e.clientY - r.top) / r.height) * 2 + 1;
    };
    let moved = 0;

    el.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      moved = 0;
      this.lastPtr = { x: e.clientX, y: e.clientY };
      el.setPointerCapture?.(e.pointerId);
      el.style.cursor = 'grabbing';
    });
    el.addEventListener('pointermove', (e) => {
      updateNdc(e);
      if (this.dragging) {
        const dx = e.clientX - this.lastPtr.x;
        const dy = e.clientY - this.lastPtr.y;
        moved += Math.hypot(dx, dy);
        this.camYaw = Math.max(-0.95, Math.min(0.95, this.camYaw - dx * 0.006));
        this.camPitch = Math.max(0.32, Math.min(1.05, this.camPitch + dy * 0.004));
        this.lastPtr = { x: e.clientX, y: e.clientY };
      }
    });
    const up = () => {
      if (!this.dragging) return;
      this.dragging = false;
      el.style.cursor = 'grab';
      if (moved < 6) {
        this.raycaster.setFromCamera(this.ptrNdc, this.camera);
        const hits = this.raycaster.intersectObjects(this.hitMeshes, false);
        if (hits.length > 0) {
          const idx = hits[0].object.userData.voiceIndex;
          if (typeof idx === 'number') this.onSelect?.(idx, idx > 0);
        }
      }
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }

  selectVoice(idx) {
    this.activeIndex = idx;
    this.blocks.forEach((b, i) => {
      const active = i === idx;
      gsap.killTweensOf(b.mesh.position);
      gsap.to(b.mesh.position, {
        y: b.baseY + (active ? 0.24 : 0),
        duration: 0.65,
        ease: 'power3.out',
      });
      b.edgeMat.color.setHex(active ? 0x9bffeb : 0xf4e4c2);
      b.edgeMat.opacity = active ? 0.85 : 0.24;
    });
    this.labelEls.forEach((el, i) => el.classList.toggle('active', i === idx));

    const targetYaw = idx === 2 ? -0.34 : idx === 4 ? 0.34 : idx === 1 ? 0.08 : 0.14;
    gsap.to(this, { camYaw: targetYaw, duration: 1.0, ease: 'power3.out' });
  }

  resize() {
    if (!this.supported || this.disposed) return;
    const parent = this.canvas.parentElement;
    const w = Math.max(280, parent?.clientWidth || 560);
    const h = Math.max(240, parent?.clientHeight || 390);
    const dpr = getMaxPixelRatio(1.75);
    this.renderer.setSize(Math.round(w * dpr), Math.round(h * dpr), false);
    this.camera.aspect = w / h;
    this.camera.fov = w < 420 ? 44 : 38;
    this.camera.updateProjectionMatrix();
  }

  start(getVoiceLevels) {
    if (this.isActive || !this.supported) return;
    this.isActive = true;
    const projVec = new THREE.Vector3();
    const look = new THREE.Vector3(0, 0.35, -1.2);
    const shouldRender = createFrameLimiter(30);
    const render = (ms) => {
      if (!this.isActive || this.disposed) return;
      if (!shouldRender(ms || performance.now())) {
        this.rafId = requestAnimationFrame(render);
        return;
      }
      const levels = getVoiceLevels?.() || [0, 0, 0, 0];

      const cx = Math.sin(this.camYaw) * Math.cos(this.camPitch) * this.camDist;
      const cy = Math.sin(this.camPitch) * this.camDist;
      const cz = Math.cos(this.camYaw) * Math.cos(this.camPitch) * this.camDist - 0.8;
      this.camera.position.set(cx, cy, cz);
      this.camera.lookAt(look);

      const cw = this.canvas.clientWidth;
      const ch = this.canvas.clientHeight;
      this.blocks.forEach((b, i) => {
        const lvl = i > 0 ? levels[i - 1] || 0 : 0;
        const active = i === this.activeIndex;
        b.mat.emissiveIntensity = (active ? 0.56 : 0.14) + lvl * 0.55;
        if (this.labelEls[i] && cw > 0 && ch > 0) {
          projVec.copy(this.labelAnchors[i]).add(this.root.position);
          projVec.y += active ? 0.24 : 0;
          projVec.project(this.camera);
          const halfW = (this.labelEls[i].offsetWidth || 54) * 0.5 + 8;
          const rawLx = (projVec.x * 0.5 + 0.5) * cw;
          const rawLy = (-projVec.y * 0.5 + 0.5) * ch;
          const lx = Math.max(halfW, Math.min(cw - halfW, rawLx));
          const ly = Math.max(20, Math.min(ch - 20, rawLy));
          this.labelEls[i].style.transform = `translate(${lx.toFixed(1)}px, ${ly.toFixed(1)}px) translate(-50%, -50%)`;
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
