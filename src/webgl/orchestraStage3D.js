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
      this.root.position.set(0, -0.58, 1.38);
      this.scene.add(this.root);

      // Clean architectural studio lighting
      this.scene.add(new THREE.AmbientLight(0x567882, 1.12));
      const key = new THREE.DirectionalLight(0xfff1d8, 2.35);
      key.position.set(-5, 11, 6);
      const fill = new THREE.DirectionalLight(0x88e6d8, 0.95);
      fill.position.set(6.5, 6, -3);
      const back = new THREE.DirectionalLight(0xd9b677, 0.72);
      back.position.set(0, 5, -9.5);
      this.scene.add(key, fill, back);

      // Front semicircular dark slate/oak conductor apron
      const apronShape = new THREE.Shape();
      apronShape.absarc(0, 0, 1.72, Math.PI, 0, true);
      apronShape.lineTo(1.72, -0.34);
      apronShape.lineTo(-1.72, -0.34);
      apronShape.closePath();
      const apronGeo = new THREE.ExtrudeGeometry(apronShape, {
        depth: 0.16,
        bevelEnabled: true,
        bevelSize: 0.03,
        bevelThickness: 0.03,
        bevelSegments: 2,
      });
      apronGeo.rotateX(-Math.PI / 2);
      const apron = new THREE.Mesh(
        apronGeo,
        new THREE.MeshStandardMaterial({ color: 0x0d212c, roughness: 0.54, metalness: 0.25 })
      );
      this.root.add(apron);

      // Concentric brass acoustic stage trim arcs (podium apron + riser steps)
      const trimMat = new THREE.MeshStandardMaterial({ color: 0xdec18e, roughness: 0.35, metalness: 0.78 });
      [
        { r: 1.72, y: 0.2, tube: 0.018 },
        { r: 2.7, y: 0.52, tube: 0.011 },
        { r: 4.06, y: 1.04, tube: 0.01 },
      ].forEach((arc) => {
        const trim = new THREE.Mesh(new THREE.TorusGeometry(arc.r, arc.tube, 8, 72, Math.PI), trimMat);
        trim.rotation.x = Math.PI / 2;
        trim.rotation.z = Math.PI;
        trim.position.y = arc.y;
        this.root.add(trim);
      });

      // Quiet architectural outer acoustic shell gallery framing the symphony semicircle
      const hallMat = new THREE.MeshStandardMaterial({
        color: 0x0f2530,
        roughness: 0.65,
        metalness: 0.18,
        transparent: true,
        opacity: 0.52,
      });
      [
        { r1: 4.94, r2: 5.45, a1: 2.38, a2: 3.08, h: 1.85 },
        { r1: 4.94, r2: 5.48, a1: 1.56, a2: 2.34, h: 2.18 },
        { r1: 4.94, r2: 5.48, a1: 0.76, a2: 1.52, h: 2.18 },
        { r1: 4.94, r2: 5.45, a1: 0.06, a2: 0.72, h: 1.85 },
      ].forEach((b) => {
        const mesh = new THREE.Mesh(createWedgeGeometry(b.r1, b.r2, b.a1, b.a2, b.h, 0.028), hallMat);
        mesh.position.y = 0.0;
        this.root.add(mesh);
      });

      // Full Symphony Orchestra 15-section layout (aligned 1:1 with VOICES indices in misolData.js):
      // 0: Conductor | 1: Vln I | 2: Vln II | 3: Viola | 4: Cello | 5: Double Bass
      // 6: Harp/Piano | 7: Flute | 8: Oboe | 9: Clarinet | 10: Bassoon
      // 11: Horn | 12: Trumpet | 13: Trombone/Tuba | 14: Timpani/Percussion
      const defs = [
        // 0: Conductor Podium
        { type: 'circle', r: 0.48, h: 0.30, y: 0.16, x: 0, z: -0.62, color: 0xead09e, emissive: 0x6b4e23, labelY: 0.85 },
        // Row 1 — Strings (front semicircular sweep, low tier h=0.40..0.46)
        { type: 'wedge', r1: 1.78, r2: 2.66, a1: 2.38, a2: 3.06, h: 0.42, y: 0.0, color: 0xe3bf78, emissive: 0x5c461b, labelY: 0.90 }, // 1 Violin I
        { type: 'wedge', r1: 1.78, r2: 2.66, a1: 1.64, a2: 2.32, h: 0.44, y: 0.0, color: 0xcfa55e, emissive: 0x523b16, labelY: 0.92 }, // 2 Violin II
        { type: 'wedge', r1: 1.78, r2: 2.66, a1: 0.88, a2: 1.56, h: 0.46, y: 0.0, color: 0x5ca49b, emissive: 0x194742, labelY: 0.94 }, // 3 Viola
        { type: 'wedge', r1: 1.78, r2: 2.66, a1: 0.10, a2: 0.82, h: 0.48, y: 0.0, color: 0xb97b50, emissive: 0x4f2c17, labelY: 0.96 }, // 4 Cello
        // Row 2 — Outer Wings (Double Bass right, Harp/Keyboard left)
        { type: 'wedge', r1: 2.74, r2: 3.74, a1: 0.08, a2: 0.56, h: 0.72, y: 0.0, color: 0x8f5b39, emissive: 0x3b2110, labelY: 1.18 }, // 5 Double Bass
        { type: 'wedge', r1: 2.74, r2: 3.74, a1: 2.58, a2: 3.06, h: 0.68, y: 0.0, color: 0xdfd3b4, emissive: 0x4d432f, labelY: 1.14 }, // 6 Harp & Piano
        // Row 2/3 — Raised Center Woodwinds
        { type: 'wedge', r1: 2.74, r2: 3.36, a1: 1.59, a2: 2.08, h: 0.78, y: 0.0, color: 0x82ddd2, emissive: 0x1c5956, labelY: 1.24 }, // 7 Flute / Piccolo
        { type: 'wedge', r1: 2.74, r2: 3.36, a1: 1.06, a2: 1.55, h: 0.78, y: 0.0, color: 0x62bfb6, emissive: 0x164a47, labelY: 1.24 }, // 8 Oboe / Eng. Horn
        { type: 'wedge', r1: 3.44, r2: 4.02, a1: 1.59, a2: 2.08, h: 0.98, y: 0.0, color: 0x4b9a9c, emissive: 0x143e40, labelY: 1.44 }, // 9 Clarinet
        { type: 'wedge', r1: 3.44, r2: 4.02, a1: 1.06, a2: 1.55, h: 0.98, y: 0.0, color: 0x37767c, emissive: 0x0f2f33, labelY: 1.44 }, // 10 Bassoon
        // Row 3/4 — Brass Arc
        { type: 'wedge', r1: 2.74, r2: 3.92, a1: 2.13, a2: 2.53, h: 0.98, y: 0.0, color: 0xcc9d54, emissive: 0x4f3817, labelY: 1.44 }, // 11 French Horn
        { type: 'wedge', r1: 4.12, r2: 4.74, a1: 1.59, a2: 2.18, h: 1.28, y: 0.0, color: 0xd99b47, emissive: 0x5c3810, labelY: 1.72 }, // 12 Trumpet
        { type: 'wedge', r1: 2.82, r2: 3.96, a1: 0.61, a2: 1.01, h: 1.12, y: 0.0, color: 0xa6693a, emissive: 0x422410, labelY: 1.56 }, // 13 Trombone / Tuba
        // Row 4 — Elevated Rear Crown Percussion & Timpani
        { type: 'wedge', r1: 4.12, r2: 4.86, a1: 0.72, a2: 1.54, h: 1.42, y: 0.0, color: 0x8d796f, emissive: 0x362b26, labelY: 1.88 }, // 14 Timpani / Perc.
      ];

      this.camYaw = 0.12;
      this.camPitch = 0.64;
      this.camDist = 12.15;

      defs.forEach((d, idx) => {
        let geo;
        let anchor;
        if (d.type === 'circle') {
          geo = new THREE.CylinderGeometry(d.r, d.r + 0.04, d.h, 36);
          anchor = new THREE.Vector3(d.x, d.y + d.labelY, d.z);
        } else {
          geo = createWedgeGeometry(d.r1, d.r2, d.a1, d.a2, d.h, 0.036);
          const midA = (d.a1 + d.a2) * 0.5;
          const midR = (d.r1 + d.r2) * 0.5;
          anchor = new THREE.Vector3(Math.cos(midA) * midR, d.labelY, -Math.sin(midA) * midR);
        }

        const mat = new THREE.MeshStandardMaterial({
          color: d.color,
          emissive: d.emissive,
          emissiveIntensity: idx === 0 ? 0.52 : 0.16,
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

        const edges = new THREE.EdgesGeometry(geo, 28);
        const edgeMat = new THREE.LineBasicMaterial({ color: 0xf4e4c2, transparent: true, opacity: 0.22 });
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
      btn.className = 'stage3d-label stage3d-label--symph' + (idx === 0 ? ' active' : '');
      btn.setAttribute('aria-label', v.name);
      btn.title = v.name;
      const shortEl = document.createElement('abbr');
      shortEl.textContent = v.short || v.name;
      const titleEl = document.createElement('span');
      titleEl.textContent = v.name;
      btn.appendChild(shortEl);
      btn.appendChild(titleEl);
      btn.addEventListener('click', () => this.onSelect?.(idx, Boolean(v.audioPart)));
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
        this.camYaw = Math.max(-0.98, Math.min(0.98, this.camYaw - dx * 0.006));
        this.camPitch = Math.max(0.32, Math.min(1.08, this.camPitch + dy * 0.004));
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
          if (typeof idx === 'number') {
            this.onSelect?.(idx, Boolean(this.voices[idx]?.audioPart));
          }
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
        y: b.baseY + (active ? 0.28 : 0),
        duration: 0.65,
        ease: 'power3.out',
      });
      b.edgeMat.color.setHex(active ? 0x9bffeb : 0xf4e4c2);
      b.edgeMat.opacity = active ? 0.92 : 0.22;
    });
    this.labelEls.forEach((el, i) => el.classList.toggle('active', i === idx));

    const anchor = this.labelAnchors[idx];
    const targetYaw = anchor ? Math.max(-0.45, Math.min(0.45, Math.atan2(anchor.x, Math.max(1.2, -anchor.z + 2.2)) * 0.65)) : 0.12;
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
    this.camera.fov = w < 420 ? 48 : 39;
    this.camera.updateProjectionMatrix();
  }

  start(getVoiceLevels) {
    if (this.isActive || !this.supported) return;
    this.isActive = true;
    const projVec = new THREE.Vector3();
    const look = new THREE.Vector3(0, 0.35, -1.65);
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
      const cz = Math.cos(this.camYaw) * Math.cos(this.camPitch) * this.camDist - 1.15;
      this.camera.position.set(cx, cy, cz);
      this.camera.lookAt(look);

      const cw = this.canvas.clientWidth;
      const ch = this.canvas.clientHeight;
      this.blocks.forEach((b, i) => {
        const vIdx = this.voices[i]?.scoreVoiceIdx ?? -1;
        const lvl = vIdx >= 0 ? levels[vIdx] || 0 : 0;
        const active = i === this.activeIndex;
        b.mat.emissiveIntensity = (active ? 0.56 : 0.14) + lvl * 0.58;
        if (this.labelEls[i] && cw > 0 && ch > 0) {
          projVec.copy(this.labelAnchors[i]).add(this.root.position);
          projVec.y += active ? 0.3 : 0;
          projVec.project(this.camera);
          const halfW = (this.labelEls[i].offsetWidth || 28) * 0.5 + 6;
          const rawLx = (projVec.x * 0.5 + 0.5) * cw;
          const rawLy = (-projVec.y * 0.5 + 0.5) * ch;
          const lx = Math.max(halfW, Math.min(cw - halfW, rawLx));
          const ly = Math.max(18, Math.min(ch - 18, rawLy));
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
