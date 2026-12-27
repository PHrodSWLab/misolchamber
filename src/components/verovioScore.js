import { PRELUDE_SCORE } from '../data/misolData.js';

const MAX_BURST_RINGS = 24;

/**
 * Mounts any genuine Verovio 6.5.0 engraved Leipzig SVG score (multi-movement ready!).
 * Key precision guarantees:
 * - Builds a piecewise-linear (beat <-> svgX) anchor table directly from EVERY rendered
 *   Verovio notehead getBBox() center so the playhead beam sweeps dead-center over every
 *   note on the exact millisecond it sounds, and lands cleanly on Bar 8's final barline
 *   at beat === totalBeats (never wrapping backwards!).
 * - Clicking anywhere on the score inverts the exact same anchor table for beat-accurate scrubbing.
 * - Supports live staff label localization (`setPartLabels`) for all 6 languages!
 */
export function mountVerovioScore(containerEl, { svgRaw, score = PRELUDE_SCORE, onScrub, onNoteClick }) {
  containerEl.innerHTML = svgRaw;
  const svg = containerEl.querySelector('svg');
  if (!svg) return null;

  svg.classList.add('verovio-score-svg');
  svg.removeAttribute('width');
  svg.removeAttribute('height');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');

  const innerSvg = svg.querySelector('svg.definition-scale') || svg;
  const pageMargin = innerSvg.querySelector('g.page-margin');
  const vb = (innerSvg.getAttribute('viewBox') || '0 0 15080 6080').split(/\s+/).map(Number);

  // Parse page-margin translation so playhead & burst coordinates align in innerSvg space
  let marginTx = 0;
  let marginTy = 0;
  if (pageMargin) {
    const m = /translate\(\s*([-\d.]+)[\s,]+([-\d.]+)/.exec(pageMargin.getAttribute('transform') || '');
    if (m) {
      marginTx = Number(m[1]) || 0;
      marginTy = Number(m[2]) || 0;
    }
  }

  const timers = new Set();
  const noteTimers = new Map();
  let disposed = false;

  const trackTimer = (fn, ms) => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      if (!disposed) fn();
    }, ms);
    timers.add(id);
    return id;
  };

  const ns = 'http://www.w3.org/2000/svg';
  const noteByIdx = new Map();
  const eventIds = score.eventIds || score.events.map((_, i) => `e-${i}`);
  score.events.forEach((ev, idx) => {
    const domId = eventIds[idx] || `e-${idx}`;
    const el = svg.querySelector(`g.note[data-id="${domId}"]`);
    if (!el) return;
    el.dataset.idx = String(idx);
    el.dataset.part = ev[0];
    el.style.cursor = 'pointer';
    try {
      const bb = el.getBBox();
      const hit = document.createElementNS(ns, 'circle');
      hit.setAttribute('cx', String(bb.x + bb.width * 0.5));
      hit.setAttribute('cy', String(bb.y + bb.height * 0.5));
      hit.setAttribute('r', '185');
      hit.setAttribute('fill', 'transparent');
      hit.setAttribute('stroke', 'none');
      el.appendChild(hit);
    } catch {
      // Fallback relies on CSS bounding-box
    }
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      onNoteClick?.(idx, ev);
    });
    noteByIdx.set(idx, el);
  });

  const voiceIdByIdx = ['flute', 'violin', 'viola', 'cello'];
  const measureEls = Array.from(svg.querySelectorAll('g.measure'));
  measureEls.forEach((m, mIdx) => {
    m.dataset.bar = String(mIdx);
    m.querySelectorAll(':scope > g.staff').forEach((st, i) => {
      st.dataset.part = voiceIdByIdx[i] || 'flute';
    });
  });

  const labelEls = Array.from(svg.querySelectorAll('g.label'));
  labelEls.forEach((lbl, i) => {
    lbl.dataset.part = voiceIdByIdx[i % 4] || 'flute';
  });

  const staffBands = [0, 1, 2, 3].map((v) => {
    const sample = svg.querySelector(`g.measure g.staff[data-part="${voiceIdByIdx[v]}"]`);
    if (!sample) return vb[1] + (v + 0.5) * (vb[3] / 4);
    try {
      const bb = sample.getBBox();
      return bb.y + bb.height * 0.5;
    } catch {
      return vb[1] + (v + 0.5) * (vb[3] / 4);
    }
  });
  svg.querySelectorAll('g.slur, g.hairpin, g.dynam').forEach((el) => {
    try {
      const bb = el.getBBox();
      const cy = bb.y + bb.height * 0.5;
      let best = 0;
      let bestDist = Infinity;
      staffBands.forEach((sy, i) => {
        const d = Math.abs(cy - sy);
        if (d < bestDist) {
          bestDist = d;
          best = i;
        }
      });
      el.dataset.part = voiceIdByIdx[best];
    } catch {
      // Skip unmeasurable
    }
  });

  // Mount overlay layers inside pageMargin (so coordinates match note/measure getBBox directly!)
  const overlayHost = pageMargin || innerSvg;
  const defs = svg.querySelector('defs') || svg.insertBefore(document.createElementNS(ns, 'defs'), svg.firstChild);
  if (!defs.querySelector('#vAuraGrad')) {
    const auraGrad = document.createElementNS(ns, 'linearGradient');
    auraGrad.setAttribute('id', 'vAuraGrad');
    auraGrad.setAttribute('x1', '0');
    auraGrad.setAttribute('x2', '1');
    auraGrad.setAttribute('y1', '0');
    auraGrad.setAttribute('y2', '0');
    [
      ['0%', 'rgba(143,255,228,0)'],
      ['50%', 'rgba(143,255,228,0.22)'],
      ['100%', 'rgba(143,255,228,0)'],
    ].forEach(([off, col]) => {
      const st = document.createElementNS(ns, 'stop');
      st.setAttribute('offset', off);
      st.setAttribute('stop-color', col);
      auraGrad.appendChild(st);
    });
    defs.appendChild(auraGrad);
  }

  const burstLayer = document.createElementNS(ns, 'g');
  burstLayer.setAttribute('class', 'verovio-bursts');
  burstLayer.setAttribute('pointer-events', 'none');
  overlayHost.appendChild(burstLayer);

  const playhead = document.createElementNS(ns, 'g');
  playhead.setAttribute('class', 'verovio-playhead');
  playhead.setAttribute('style', 'pointer-events:none;opacity:0;transition:opacity 0.25s ease');

  const overlayTop = 120;
  const overlayHeight = Math.max(2400, vb[3] - marginTy * 2 - 220);

  const auraRect = document.createElementNS(ns, 'rect');
  auraRect.setAttribute('x', '-210');
  auraRect.setAttribute('y', String(overlayTop));
  auraRect.setAttribute('width', '420');
  auraRect.setAttribute('height', String(overlayHeight));
  auraRect.setAttribute('fill', 'url(#vAuraGrad)');

  const beam = document.createElementNS(ns, 'line');
  beam.setAttribute('x1', '0');
  beam.setAttribute('x2', '0');
  beam.setAttribute('y1', String(overlayTop));
  beam.setAttribute('y2', String(overlayTop + overlayHeight));
  beam.setAttribute('stroke', '#8fffe4');
  beam.setAttribute('stroke-width', '26');
  beam.setAttribute('stroke-linecap', 'round');

  playhead.appendChild(auraRect);
  playhead.appendChild(beam);
  overlayHost.appendChild(playhead);

  // Build exact notehead-anchored (beat -> x) table in overlayHost coordinate space
  const beatAnchors = [];
  let minAnchorX = 1200;
  let maxAnchorX = vb[2] - marginTx - 200;

  const refreshBounds = () => {
    beatAnchors.length = 0;
    const byBeat = new Map();

    score.events.forEach((ev, idx) => {
      const startBeat = ev[3];
      const el = noteByIdx.get(idx);
      if (!el) return;
      try {
        // Measure notehead path/use directly when present so stems/accidentals don't skew center X
        const head = el.querySelector('g.notehead') || el;
        const bb = head.getBBox();
        if (bb.width > 0) {
          const cx = bb.x + bb.width * 0.5;
          if (!byBeat.has(startBeat)) byBeat.set(startBeat, []);
          byBeat.get(startBeat).push(cx);
        }
      } catch {
        // Ignore unmeasurable
      }
    });

    const sortedBeats = Array.from(byBeat.keys()).sort((a, b) => a - b);
    sortedBeats.forEach((b) => {
      const xs = byBeat.get(b);
      const avgX = xs.reduce((a, c) => a + c, 0) / xs.length;
      if (beatAnchors.length === 0 || avgX > beatAnchors[beatAnchors.length - 1].x) {
        beatAnchors.push({ beat: b, x: avgX });
      }
    });

    // Anchor end of final measure right barline to totalBeats so beat===32 never jumps backward
    const lastMeasure = measureEls[measureEls.length - 1];
    if (lastMeasure) {
      try {
        const bb = lastMeasure.getBBox();
        const endX = bb.x + bb.width - 70;
        if (beatAnchors.length === 0 || endX > beatAnchors[beatAnchors.length - 1].x) {
          beatAnchors.push({ beat: score.totalBeats, x: endX });
        }
      } catch {
        // Ignore
      }
    }

    if (beatAnchors.length >= 2) {
      minAnchorX = beatAnchors[0].x;
      maxAnchorX = beatAnchors[beatAnchors.length - 1].x;
    }
  };
  refreshBounds();

  const beatToX = (rawBeat) => {
    const beat = Math.max(0, Math.min(score.totalBeats, Number(rawBeat) || 0));
    if (beatAnchors.length < 2) {
      return minAnchorX + (maxAnchorX - minAnchorX) * (beat / score.totalBeats);
    }
    if (beat <= beatAnchors[0].beat) return beatAnchors[0].x;
    const last = beatAnchors[beatAnchors.length - 1];
    if (beat >= last.beat) return last.x;

    for (let i = 0; i < beatAnchors.length - 1; i++) {
      const a = beatAnchors[i];
      const b = beatAnchors[i + 1];
      if (beat >= a.beat && beat <= b.beat) {
        const frac = (beat - a.beat) / Math.max(1e-6, b.beat - a.beat);
        return a.x + (b.x - a.x) * frac;
      }
    }
    return last.x;
  };

  const xToBeat = (svgLocalX) => {
    if (beatAnchors.length < 2) {
      const ratio = Math.max(0, Math.min(1, (svgLocalX - minAnchorX) / Math.max(1, maxAnchorX - minAnchorX)));
      return ratio * score.totalBeats;
    }
    if (svgLocalX <= beatAnchors[0].x) return beatAnchors[0].beat;
    const last = beatAnchors[beatAnchors.length - 1];
    if (svgLocalX >= last.x) return last.beat;
    for (let i = 0; i < beatAnchors.length - 1; i++) {
      const a = beatAnchors[i];
      const b = beatAnchors[i + 1];
      if (svgLocalX >= a.x && svgLocalX <= b.x) {
        const frac = (svgLocalX - a.x) / Math.max(1e-6, b.x - a.x);
        return a.beat + (b.beat - a.beat) * frac;
      }
    }
    return last.beat;
  };

  let downX = 0;
  let downY = 0;
  svg.addEventListener('pointerdown', (e) => {
    downX = e.clientX;
    downY = e.clientY;
  });
  svg.addEventListener('click', (e) => {
    if (Math.hypot(e.clientX - downX, e.clientY - downY) > 10) return;
    const r = innerSvg.getBoundingClientRect();
    const rootX = vb[0] + ((e.clientX - r.left) / Math.max(1, r.width)) * vb[2];
    const localX = rootX - marginTx;
    onScrub?.(xToBeat(localX));
  });

  const spawnBurst = (idx, color = '#8fffe4') => {
    if (disposed) return;
    const el = noteByIdx.get(idx);
    if (!el) return;
    el.classList.add('is-lit');
    const prevTimer = noteTimers.get(idx);
    if (prevTimer) {
      window.clearTimeout(prevTimer);
      timers.delete(prevTimer);
    }
    const nt = trackTimer(() => {
      el.classList.remove('is-lit');
      noteTimers.delete(idx);
    }, 820);
    noteTimers.set(idx, nt);

    try {
      while (burstLayer.childElementCount >= MAX_BURST_RINGS) {
        burstLayer.firstElementChild?.remove();
      }
      const head = el.querySelector('g.notehead') || el;
      const bb = head.getBBox();
      const cx = bb.x + bb.width * 0.5;
      const cy = bb.y + bb.height * 0.5;
      const ring = document.createElementNS(ns, 'circle');
      ring.setAttribute('cx', String(cx));
      ring.setAttribute('cy', String(cy));
      ring.setAttribute('r', '90');
      ring.setAttribute('fill', 'none');
      ring.setAttribute('stroke', color);
      ring.setAttribute('stroke-width', '28');
      ring.setAttribute('class', 'verovio-burst-ring');
      burstLayer.appendChild(ring);
      trackTimer(() => ring.remove(), 950);
    } catch {
      // Ignore if unmeasurable
    }
  };

  let lastBarHighlight = -1;

  return {
    svg,
    refreshBounds,
    spawnBurst,
    setPartLabels(labelsArr) {
      if (!Array.isArray(labelsArr)) return;
      labelEls.forEach((lbl, i) => {
        const leafSpan =
          lbl.querySelector('tspan[font-size]') ||
          lbl.querySelector('tspan.text > tspan') ||
          lbl.querySelector('text');
        if (leafSpan && labelsArr[i % 4]) {
          leafSpan.textContent = labelsArr[i % 4];
        }
      });
    },
    setMutedParts(mutedSet) {
      svg.querySelectorAll('[data-part]').forEach((el) => {
        if (el.classList.contains('verovio-burst-ring')) return;
        el.classList.toggle('is-dimmed', mutedSet.has(el.dataset.part));
      });
    },
    getPlayheadRatio(beat) {
      const rootX = beatToX(beat) + marginTx;
      return Math.max(0, Math.min(1, (rootX - vb[0]) / Math.max(1, vb[2])));
    },
    updatePlayhead(beat, active, tail = false) {
      const x = beatToX(beat);
      playhead.style.opacity = active || tail || beat > 0.02 ? (tail ? '0.45' : '1') : '0';
      playhead.setAttribute('transform', `translate(${x.toFixed(1)} 0)`);
      const barIdx = active ? Math.min(measureEls.length - 1, Math.floor(beat / 4)) : -1;
      if (barIdx !== lastBarHighlight) {
        measureEls.forEach((m, i) => m.classList.toggle('is-current', i === barIdx));
        lastBarHighlight = barIdx;
      }
    },
    dispose() {
      disposed = true;
      timers.forEach((id) => window.clearTimeout(id));
      timers.clear();
      noteTimers.clear();
      burstLayer.replaceChildren();
    },
    getExportSvg() {
      return svgRaw.replace(
        '<svg ',
        '<svg style="background:#06121b;color:#f3ebdc;fill:#f3ebdc;stroke:#f3ebdc;" '
      );
    },
  };
}
