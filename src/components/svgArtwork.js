import worldAtlas from '../data/worldAtlas.json';
import { escapeHtml } from '../utils/safeHtml.js';

/**
 * Generates crisp engraved SVG armillary crest for Light Mode / WebGL fallback.
 */
export function buildFallbackArmillarySvg() {
  const stars = Array.from({ length: 120 }, (_, i) => {
    const x = ((i * 127.43) % 800) - 400;
    const y = ((i * i * 1.73) % 800) - 400;
    const r = 0.5 + (i % 5) * 0.28;
    const op = 0.16 + (i % 7) * 0.1;
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" fill="#efe1ba" opacity="${op.toFixed(2)}"/>`;
  }).join('');

  const scales = [1, 0.96, 0.56, 0.82, 0.46, 0.9, 1];
  const rings = Array.from({ length: 7 }, (_, i) => {
    const r = 318 - i * 26;
    return `<g transform="rotate(${i * 31}) scale(1 ${scales[i]})">
      <circle r="${r}" fill="none" stroke="#181210" stroke-width="15"/>
      <circle r="${r}" fill="none" stroke="url(#misolBrass)" stroke-width="11"/>
      <circle r="${r}" fill="none" stroke="#422a1b" stroke-width="5" stroke-dasharray="1 6" opacity="0.7"/>
      <circle cx="${r}" r="8" stroke="#f5d199" fill="#3a8b84"/>
    </g>`;
  }).join('');

  const ticks = Array.from({ length: 84 }, (_, i) =>
    `<path transform="rotate(${((i * 360) / 84).toFixed(2)})" d="M0 -348v${i % 12 ? 9 : 22}" stroke="#e6c693" stroke-opacity="0.72"/>`
  ).join('');

  return `
    <defs>
      <linearGradient id="misolBrass" x2="0.85" y2="1">
        <stop offset="0%" stop-color="#5e4128"/>
        <stop offset="22%" stop-color="#e5bb7e"/>
        <stop offset="40%" stop-color="#815735"/>
        <stop offset="56%" stop-color="#fff0bd"/>
        <stop offset="76%" stop-color="#a57242"/>
        <stop offset="92%" stop-color="#392b21"/>
        <stop offset="100%" stop-color="#f8d7a0"/>
      </linearGradient>
      <radialGradient id="misolAura">
        <stop offset="0%" stop-color="#e6fff8"/>
        <stop offset="24%" stop-color="#80ffeb" stop-opacity="0.65"/>
        <stop offset="100%" stop-color="#4cd5c2" stop-opacity="0"/>
      </radialGradient>
    </defs>
    ${stars}
    ${rings}
    ${ticks}
    <circle r="118" fill="url(#misolAura)"/>
    <path d="M0 -98Q8 -6 66 0Q7 8 0 98Q-8 6 -66 0Q-8 -8 0 -98Z" fill="#ecfff8"/>
  `;
}

/**
 * Renders the SVG constellation orbital background with starfield and ellipses.
 */
export function buildConstellationSvg() {
  const stars = Array.from({ length: 180 }, (_, i) => {
    const x = (i * 127.43) % 600;
    const y = (i * i * 1.73) % 380;
    const r = 0.45 + (i % 5) * 0.25;
    const op = 0.14 + (i % 7) * 0.11;
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" fill="#efe1ba" opacity="${op.toFixed(2)}"/>`;
  }).join('');

  const orbits = [0, 44, -36]
    .map(
      (a) =>
        `<ellipse transform="rotate(${a} 300 190)" cx="300" cy="190" rx="242" ry="108" fill="none" stroke="#dabd85" stroke-dasharray="2 6" stroke-width="0.9" opacity="0.5"/>`
    )
    .join('');

  // Subtle connecting golden chord lines between MISOL center and ally seats
  const links = `
    <path class="constellation-link" d="M300 182 L114 106 M300 182 L486 236 M300 182 L192 304" fill="none" stroke="#8fe8db" stroke-opacity="0.28" stroke-width="1" stroke-dasharray="4 6"/>
  `;

  return `${stars}${orbits}${links}<circle cx="300" cy="182" r="96" fill="none" stroke="#dec18e" stroke-opacity="0.16" stroke-width="0.7"/>`;
}

/**
 * Renders the fallback orthographic SVG globe using Natural Earth TopoJSON.
 */
export function renderFallbackGlobe(svgEl, locations, focusIdx, lon = 95, lat = 26) {
  const coasts = worldAtlas.arcs.map((arc) => {
    let x = 0;
    let y = 0;
    const [u, v] = worldAtlas.transform.scale;
    const [a, b] = worldAtlas.transform.translate;
    return arc.map(([i, j]) => [(x += i) * u + a, (y += j) * v + b]);
  });

  const project = (l, b) => {
    const r = Math.PI / 180;
    const x = (l - lon) * r;
    const y = b * r;
    const z = lat * r;
    const c = Math.cos(y) * Math.cos(x);
    return [162 * Math.cos(y) * Math.sin(x), 162 * (c * Math.sin(z) - Math.sin(y) * Math.cos(z)), Math.sin(y) * Math.sin(z) + c * Math.cos(z)];
  };

  let outline = '';
  for (const arc of coasts) {
    let pen = false;
    for (const p of arc) {
      const [x, y, z] = project(...p);
      if (z >= 0) outline += `${pen ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
      pen = z >= 0;
    }
  }

  let lines = '';
  const trace = (fn) => {
    let pen = false;
    for (let i = -180; i <= 180; i += 4) {
      const [x, y, z] = project(...fn(i));
      if (z >= 0) lines += `${pen ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
      pen = z >= 0;
    }
  };
  for (let a = -60; a <= 60; a += 30) trace((i) => [i, a]);
  for (let a = -180; a < 180; a += 30) trace((i) => [a, i / 2]);

  const labelOffset = {
    thailand: [-26, -11, 'end'],
    germany: [10, -14, 'start'],
    russia: [0, -13, 'middle'],
    tw: [16, -5, 'start'],
    hk: [-14, 15, 'end'],
    my: [-14, 4, 'end'],
    sg: [14, 18, 'start'],
    jp: [14, -10, 'start'],
    gb: [-12, 16, 'end'],
  };
  const markers = locations
    .map((loc, i) => {
      const [x, y, z] = project(loc.lon, loc.lat);
      if (z < 0) return '';
      const active = i === focusIdx;
      const isMember = loc.kind === 'member';
      const [dx, dy, anchor] = labelOffset[loc.id] || [0, -13, 'middle'];
      const color = active ? '#9bffeb' : isMember ? '#8fffe4' : '#f2d194';
      const showLabel = !isMember || active || ['tw', 'my', 'sg', 'jp', 'gb', 'hk'].includes(loc.id);
      return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})" fill="${color}">
        <circle r="${isMember ? 8 : 11}" opacity="0.22"/><circle r="${isMember ? 3 : 4}"/>
        ${
          showLabel
            ? `<text x="${dx}" y="${dy}" text-anchor="${anchor}" font-size="${isMember ? 11 : 12.5}" font-family="'Noto Serif TC',serif" style="paint-order:stroke fill;stroke:#061320;stroke-width:3.5px;stroke-linejoin:round">${escapeHtml(loc.name)}</text>`
            : ''
        }
      </g>`;
    })
    .join('');

  svgEl.innerHTML = `
    <defs>
      <radialGradient id="fallbackSea" cx="0.35" cy="0.3" r="0.72">
        <stop stop-color="#1f585c"/>
        <stop offset="1" stop-color="#061320"/>
      </radialGradient>
    </defs>
    <circle r="172" stroke="#d1b077" stroke-opacity="0.7" fill="none"/>
    <circle r="162" fill="url(#fallbackSea)" stroke="#88dcd0" stroke-opacity="0.65"/>
    <path stroke="#86d8cc" stroke-opacity="0.28" stroke-width="0.6" fill="none" d="${lines}"/>
    <path stroke="#b9ebd7" stroke-width="0.95" fill="none" d="${outline}"/>
    ${markers}
  `;
}

/**
 * Renders the refined chamber orchestra stage seating diagram SVG with glowing acoustic arcs.
 */
export function buildSeatingSvg(svgEl, voices, activeIndex, voiceLevels = [0, 0, 0, 0]) {
  const arcs = [94, 148, 202]
    .map(
      (r, idx) =>
        `<path class="seat-arc" d="M${250 - r} 236 a${r} ${r} 0 0 1 ${2 * r} 0" fill="none" stroke="#c9ad78" stroke-opacity="${0.4 - idx * 0.08}" stroke-width="${idx === 0 ? 1.0 : 0.75}" stroke-dasharray="${idx === 2 ? '3 6' : 'none'}"/>`
    )
    .join('');

  // Subtle floor concentric timber lines below conductor podium
  const stageBase = `
    <ellipse cx="250" cy="242" rx="224" ry="22" fill="rgba(222,193,142,0.035)" stroke="#dec18e" stroke-opacity="0.16" stroke-width="0.75"/>
    <path d="M250 242 L250 56 M250 242 L120 174 M250 242 L250 148 M250 242 L380 174" stroke="#dec18e" stroke-opacity="0.12" stroke-width="0.7" stroke-dasharray="2 5"/>
  `;

  const seats = voices
    .map((v, j) => {
      const [x, y] = v.seat;
      const clampedY = j === 0 ? 242 : y - 8;
      const isSelected = activeIndex === j;
      const level = j > 0 ? voiceLevels[j - 1] || 0 : 0;
      const color = isSelected ? '#95f5e6' : '#e2c590';
      const pulseR = 20 + level * 16 + (isSelected ? 6 : 0);
      return `<g class="seat-node" data-seat="${j}" transform="translate(${x} ${clampedY})" style="cursor:pointer" role="button" tabindex="0" aria-label="選擇${escapeHtml(v.name)}">
        <circle class="seat-halo" r="${pulseR.toFixed(1)}" fill="${color}" fill-opacity="${(isSelected ? 0.14 : 0.05 + level * 0.14).toFixed(2)}" stroke="${color}" stroke-opacity="${isSelected ? 0.85 : 0.35}" stroke-width="${isSelected ? 1.3 : 0.8}"/>
        <circle r="${isSelected ? 7.2 : 5.2}" fill="${color}"/>
        ${isSelected ? `<circle r="12.5" fill="none" stroke="${color}" stroke-opacity="0.55" stroke-width="0.8"/>` : ''}
        <text y="${j === 0 ? 37 : 38}" text-anchor="middle" fill="${isSelected ? '#eafffb' : '#ebd5a7'}" font-size="13.5" font-family="'Noto Serif TC','Songti TC',serif" letter-spacing="0.15em" style="paint-order:stroke fill;stroke:#06121b;stroke-width:5px;stroke-linejoin:round">${escapeHtml(v.name)}</text>
        ${j > 0 ? `<text y="53" text-anchor="middle" fill="#90b2b5" font-size="10" font-family="Georgia,serif" letter-spacing="0.11em" style="paint-order:stroke fill;stroke:#06121b;stroke-width:4px;stroke-linejoin:round">${escapeHtml(v.latin)}</text>` : ''}
      </g>`;
    })
    .join('');

  svgEl.innerHTML = `${stageBase}${arcs}${seats}`;
}
