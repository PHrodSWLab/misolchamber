import * as THREE from 'three';
import gsap from 'gsap';
import worldAtlas from '../data/worldAtlas.json';
import { disposeObject3D, getMaxPixelRatio, createFrameLimiter } from './disposeScene.js';

function latLonToVec3(lon, lat, r) {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lon + 180) * (Math.PI / 180);
  return new THREE.Vector3(
    -r * Math.sin(phi) * Math.cos(theta),
    r * Math.cos(phi),
    r * Math.sin(phi) * Math.sin(theta)
  );
}

function decodeArcs(topology) {
  const [sx, sy] = topology.transform.scale;
  const [tx, ty] = topology.transform.translate;
  return topology.arcs.map((arc) => {
    let x = 0;
    let y = 0;
    return arc.map(([dx, dy]) => {
      x += dx;
      y += dy;
      return [x * sx + tx, y * sy + ty];
    });
  });
}

const ATMOS_VERT = `
varying vec3 vNormal;
varying vec3 vViewPos;
void main() {
  vNormal = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewPos = mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`;

const ATMOS_FRAG = `
precision highp float;
varying vec3 vNormal;
varying vec3 vViewPos;
uniform vec3 uColor;
void main() {
  vec3 v = normalize(-vViewPos);
  float rim = pow(1.0 - max(0.0, dot(normalize(vNormal), v)), 3.2);
  gl_FragColor = vec4(uColor, rim * 0.62);
}
`;

/**
 * V1.0 3D Celestial Tour Globe elevated with softly pulsing celadon-jade
 * member-region nodes alongside the champagne-gold historical tour footprints.
 */
export class TourGlobe {
  constructor(canvas, footprintLocations, memberLocations = [], formerLocations = [], onSelect = null) {
    this.canvas = canvas;
    this.footprints = footprintLocations;
    this.members = memberLocations;
    this.former = formerLocations;
    this.allLocations = [...footprintLocations, ...memberLocations, ...formerLocations];
    this.onSelect = onSelect;
    this.supported = false;
    this.disposed = false;
    this.focusId = null;
    this.filter = 'all'; // 'all' | 'footprint' | 'member' | 'former'
    this.rotation = { lon: 108, lat: 20 };
    this.vel = { lon: 0, lat: 0 };
    this.dragging = false;
    this.lastPointer = { x: 0, y: 0 };
    this.rafId = 0;
    this.isActive = false;
    this.arcLines = [];
    this.markerEntries = [];

    try {
      const ctx = canvas.getContext('webgl2', { alpha: true, antialias: true })
        || canvas.getContext('webgl', { alpha: true, antialias: true });
      if (!ctx) return;

      this.renderer = new THREE.WebGLRenderer({ canvas, context: ctx, alpha: true, antialias: true });
      this.renderer.setClearColor(0x000000, 0);
      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(34, 1, 0.1, 40);
      this.camera.position.z = 6.08;

      // V1.0 antique brass astrolabe meridian cradle
      const cradle = new THREE.Mesh(
        new THREE.TorusGeometry(1.74, 0.022, 16, 128),
        new THREE.MeshBasicMaterial({ color: 0xd6b479, transparent: true, opacity: 0.72 })
      );
      const cradleInner = new THREE.Mesh(
        new THREE.TorusGeometry(1.66, 0.008, 8, 128),
        new THREE.MeshBasicMaterial({ color: 0x90e4d8, transparent: true, opacity: 0.4 })
      );
      this.scene.add(cradle, cradleInner);

      this.globeGroup = new THREE.Group();
      this.scene.add(this.globeGroup);

      // Deep ocean obsidian-teal sphere
      const ocean = new THREE.Mesh(
        new THREE.SphereGeometry(1.5, 64, 64),
        new THREE.MeshPhongMaterial({
          color: 0x0a2530,
          emissive: 0x04131a,
          specular: 0x3b8f91,
          shininess: 30,
        })
      );
      this.globeGroup.add(ocean);

      const key = new THREE.DirectionalLight(0xf6dfba, 2.1);
      key.position.set(-4, 3, 5);
      const fill = new THREE.DirectionalLight(0x7be0d2, 1.0);
      fill.position.set(4, -2, 3);
      this.scene.add(key, fill, new THREE.AmbientLight(0x285660, 0.8));

      // Atmospheric rim halo
      const atmos = new THREE.Mesh(
        new THREE.SphereGeometry(1.56, 48, 48),
        new THREE.ShaderMaterial({
          vertexShader: ATMOS_VERT,
          fragmentShader: ATMOS_FRAG,
          uniforms: { uColor: { value: new THREE.Color(0x88e5d8) } },
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      this.globeGroup.add(atmos);

      // Fine graticule
      const gratPos = [];
      for (let lat = -60; lat <= 60; lat += 30) {
        for (let lon = -180; lon < 180; lon += 4) {
          const a = latLonToVec3(lon, lat, 1.503);
          const b = latLonToVec3(lon + 4, lat, 1.503);
          gratPos.push(a.x, a.y, a.z, b.x, b.y, b.z);
        }
      }
      for (let lon = -180; lon < 180; lon += 30) {
        for (let lat = -75; lat < 75; lat += 4) {
          const a = latLonToVec3(lon, lat, 1.503);
          const b = latLonToVec3(lon, lat + 4, 1.503);
          gratPos.push(a.x, a.y, a.z, b.x, b.y, b.z);
        }
      }
      const gratGeo = new THREE.BufferGeometry();
      gratGeo.setAttribute('position', new THREE.Float32BufferAttribute(gratPos, 3));
      this.globeGroup.add(
        new THREE.LineSegments(gratGeo, new THREE.LineBasicMaterial({ color: 0x7fd8cc, transparent: true, opacity: 0.16 }))
      );

      // Natural Earth TopoJSON coastlines
      const arcs = decodeArcs(worldAtlas);
      const coastPos = [];
      for (const arc of arcs) {
        for (let i = 0; i < arc.length - 1; i++) {
          const a = latLonToVec3(arc[i][0], arc[i][1], 1.508);
          const b = latLonToVec3(arc[i + 1][0], arc[i + 1][1], 1.508);
          coastPos.push(a.x, a.y, a.z, b.x, b.y, b.z);
        }
      }
      const coastGeo = new THREE.BufferGeometry();
      coastGeo.setAttribute('position', new THREE.Float32BufferAttribute(coastPos, 3));
      this.globeGroup.add(
        new THREE.LineSegments(coastGeo, new THREE.LineBasicMaterial({ color: 0xbdebd8, transparent: true, opacity: 0.72 }))
      );

      // Golden great-circle arcs connecting the 5 early tour footprints
      const fpById = new Map(footprintLocations.map((l) => [l.id, l]));
      [
        ['tw-fp', 'my-fp'],
        ['my-fp', 'thailand'],
        ['thailand', 'germany'],
        ['germany', 'russia'],
        ['tw-fp', 'germany'],
      ].forEach(([aId, bId]) => {
        const aLoc = fpById.get(aId);
        const bLoc = fpById.get(bId);
        if (!aLoc || !bLoc) return;
        const start = latLonToVec3(aLoc.lon, aLoc.lat, 1.515);
        const end = latLonToVec3(bLoc.lon, bLoc.lat, 1.515);
        const dist = start.distanceTo(end);
        const midHeight = 1.66 + Math.min(0.42, dist * 0.16);
        const mid = start.clone().add(end).multiplyScalar(0.5).normalize().multiplyScalar(midHeight);
        const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
        const line = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(curve.getPoints(48)),
          new THREE.LineBasicMaterial({ color: 0xe8c78a, transparent: true, opacity: 0.58 })
        );
        this.globeGroup.add(line);
        this.arcLines.push(line);
      });

      // Gold beacons for historical tour footprints
      footprintLocations.forEach((loc, idx) => {
        this.addMarker(loc, {
          color: 0xf2d194,
          coreRadius: 0.044,
          ringInner: 0.064,
          ringOuter: 0.094,
          phase: idx * 1.2,
        });
      });

      // Softly glowing celadon-jade micro-beacons for current member regions
      memberLocations.forEach((loc, idx) => {
        this.addMarker(loc, {
          color: 0x8fffe4,
          coreRadius: 0.028,
          ringInner: 0.044,
          ringOuter: 0.066,
          phase: idx * 0.9 + 0.5,
        });
      });

      // Delicate starlight-lavender micro-beacons for earlier/former member regions
      formerLocations.forEach((loc, idx) => {
        this.addMarker(loc, {
          color: 0xc8b8ff,
          coreRadius: 0.026,
          ringInner: 0.042,
          ringOuter: 0.064,
          phase: idx * 1.1 + 1.2,
        });
      });

      this.applyRotation();
      this.bindPointer();
      this.resize();
      this.supported = true;
    } catch (err) {
      console.warn('TourGlobe fallback:', err);
      this.supported = false;
    }
  }

  addMarker(loc, opts) {
    const pos = latLonToVec3(loc.lon, loc.lat, 1.525);
    const normal = pos.clone().normalize();
    const group = new THREE.Group();
    group.position.copy(pos);
    group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);

    const core = new THREE.Mesh(
      new THREE.SphereGeometry(opts.coreRadius, 14, 14),
      new THREE.MeshBasicMaterial({ color: opts.color })
    );
    group.add(core);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(opts.ringInner, opts.ringOuter, 28),
      new THREE.MeshBasicMaterial({ color: opts.color, side: THREE.DoubleSide, transparent: true, opacity: 0.72 })
    );
    group.add(ring);

    this.globeGroup.add(group);
    this.markerEntries.push({ loc, group, core, ring, baseColor: opts.color, phase: opts.phase });
  }

  setFilter(mode) {
    this.filter = mode;
    this.markerEntries.forEach((m) => {
      m.group.visible = mode === 'all' || m.loc.kind === mode;
    });
    this.arcLines.forEach((line) => {
      line.visible = mode === 'all' || mode === 'footprint';
    });
  }

  focusById(id) {
    const loc = this.allLocations.find((l) => l.id === id);
    if (!loc) return;
    this.focusId = id;
    this.markerEntries.forEach((m) => {
      const isFocused = m.loc.id === id;
      m.core.material.color.setHex(isFocused ? 0xffffff : m.baseColor);
      m.ring.material.color.setHex(isFocused ? 0x9bffeb : m.baseColor);
    });
    const delta = ((loc.lon - this.rotation.lon + 540) % 360) - 180;
    gsap.killTweensOf(this.rotation);
    gsap.to(this.rotation, {
      lon: this.rotation.lon + delta,
      lat: Math.max(-60, Math.min(60, loc.lat)),
      duration: 1.15,
      ease: 'power3.out',
    });
  }

  bindPointer() {
    const el = this.canvas;
    el.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.lastPointer = { x: e.clientX, y: e.clientY };
      this.vel = { lon: 0, lat: 0 };
      gsap.killTweensOf(this.rotation);
      el.setPointerCapture?.(e.pointerId);
      el.style.cursor = 'grabbing';
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastPointer.x;
      const dy = e.clientY - this.lastPointer.y;
      this.rotation.lon -= dx * 0.42;
      this.rotation.lat = Math.max(-68, Math.min(68, this.rotation.lat + dy * 0.35));
      this.vel = { lon: -dx * 0.2, lat: dy * 0.14 };
      this.lastPointer = { x: e.clientX, y: e.clientY };
    });
    const up = () => {
      this.dragging = false;
      el.style.cursor = 'grab';
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }

  applyRotation() {
    const lonRad = (this.rotation.lon + 90) * (Math.PI / 180);
    const latRad = this.rotation.lat * (Math.PI / 180);
    this.globeGroup.rotation.order = 'XYZ';
    this.globeGroup.rotation.x = latRad;
    this.globeGroup.rotation.y = -lonRad;
  }

  resize() {
    if (!this.supported || this.disposed) return;
    const parent = this.canvas.parentElement;
    const w = Math.min(540, Math.max(260, parent?.clientWidth || 420));
    const dpr = getMaxPixelRatio(1.75);
    this.renderer.setSize(Math.round(w * dpr), Math.round(w * dpr), false);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${w}px`;
  }

  start() {
    if (this.isActive || !this.supported) return;
    this.isActive = true;
    const shouldRender = createFrameLimiter(30);
    const render = (t) => {
      if (!this.isActive || this.disposed) return;
      if (!shouldRender(t)) {
        this.rafId = requestAnimationFrame(render);
        return;
      }
      if (!this.dragging) {
        this.rotation.lon += this.vel.lon;
        this.rotation.lat = Math.max(-68, Math.min(68, this.rotation.lat + this.vel.lat));
        this.vel.lon *= 0.92;
        this.vel.lat *= 0.92;
        if (Math.abs(this.vel.lon) < 0.01) {
          this.rotation.lon += 0.045;
        }
      }
      this.applyRotation();
      this.markerEntries.forEach((m) => {
        const isFocused = m.loc.id === this.focusId;
        const speed = m.loc.kind === 'member' ? 0.0024 : 0.0038;
        const breath = 0.5 + 0.5 * Math.sin(t * speed + m.phase);
        const s = isFocused ? 1.45 + breath * 0.3 : m.loc.kind === 'member' ? 0.9 + breath * 0.55 : 0.95 + breath * 0.25;
        m.ring.scale.setScalar(s);
        m.ring.material.opacity = isFocused ? 0.9 : m.loc.kind === 'member' ? 0.32 + breath * 0.42 : 0.42 + breath * 0.3;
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
