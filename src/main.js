import './styles/main.css';
import './styles/v2.css';
import './styles/v3.css';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import anime from 'animejs';
import {
  REALMS,
  VOICES,
  VOICE_FAMILIES,
  PERFORMANCES,
  PROJECTS,
  CONSTELLATION_NODES,
  GLOBE_LOCATIONS,
  MEMBER_REGIONS,
  FORMER_MEMBER_REGIONS,
  CONTACT_DRAFTS,
  PRELUDE_SCORE,
  HALL_IMAGE,
  FINALE_RUINS_IMAGE,
} from './data/misolData.js';
import { ChamberEngine, midiToName, describeInterval } from './audio/chamberEngine.js';
import { RealmBackdrop } from './webgl/realmBackdrop.js';
import { ArmillarySphere } from './webgl/armillarySphere.js';
import { OrchestraStage3D } from './webgl/orchestraStage3D.js';
import { NebulaCloud3D } from './webgl/nebulaCloud.js';
import { createFrameLimiter, getMaxPixelRatio } from './webgl/disposeScene.js';
import { WeatherParticles } from './components/weatherParticles.js';
import { mountVerovioScore } from './components/verovioScore.js';
import { SCORE_LIBRARY } from './data/scores.js';
import I18N from './data/i18n.json';
import { escapeHtml } from './utils/safeHtml.js';
import {
  buildFallbackArmillarySvg,
  buildConstellationSvg,
  renderFallbackGlobe,
  buildSeatingSvg,
} from './components/svgArtwork.js';

gsap.registerPlugin(ScrollTrigger);

const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));

const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
let isLightMode = false;
const SUPPORTED_LANGS = ['zh-Hant', 'zh-Hans', 'ja', 'ko', 'en', 'fr'];
const LANG_LABELS = {
  'zh-Hant': '繁體中文',
  'zh-Hans': '简体中文',
  ja: '日本語',
  ko: '한국어',
  en: 'English',
  fr: 'Français',
};
let currentLang = 'zh-Hant';
try {
  const savedLang = localStorage.getItem('misol-lang');
  if (SUPPORTED_LANGS.includes(savedLang)) currentLang = savedLang;
} catch {
  // Ignore storage blocks
}
const tr = () => I18N[currentLang] || I18N['zh-Hant'];
let activeScoreIdx = 0;
let activeScore = SCORE_LIBRARY[0];
let activeProjectIdx = 0;
let lastAnnouncedBar = -1;
let currentRealm = 0;
let realmFlip = 0;
let activeChair = 0;
let activeDraft = 0;
let draftValues = CONTACT_DRAFTS.map((d) => d.template);
let draftDirty = CONTACT_DRAFTS.map(() => false);
let burstState = { value: 0 };
let epilogueOpenedOnce = false;
let toastTimer = 0;
let projectImgTimer = 0;
let epilogueCloseTimer = 0;
let epilogueAutoTimer = 0;
let lastFocusedBeforeEpilogue = null;
let epilogueSentinelInView = false;
let cursorRafId = 0;

// Core engines
const audio = new ChamberEngine();
if (location.hostname === '127.0.0.1' || location.hostname === 'localhost') {
  window.__misolAudioStats = () => audio.debugStats();
  window.__misolAudioResetPeak = () => audio.resetPeakMeter();
}
let sky = null;
let armillary = null;
let weather = null;
let epilogueSnow = null;
let globe = null;
let stage3d = null;
let nebula = null;
let verovioApi = null;
let fallbackGlobeState = { lon: 98, lat: 24, focus: -1 };

function showToast(msg) {
  const el = $('#misol-toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove('show'), 2200);
}

/* -------------------------------------------
   QUALITY / MOTION MODE
------------------------------------------- */
function applyQuality() {
  const sel = $('#mode').value;
  isLightMode =
    sel === 'light' ||
    (sel === 'auto' &&
      (reducedQuery.matches ||
        Boolean(navigator.connection?.saveData) ||
        (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2)));
  document.body.classList.toggle('light', isLightMode);
  document.body.classList.toggle('rich', !isLightMode);

  if (isLightMode) {
    globe?.stop();
    stage3d?.stop();
    nebula?.stop();
    const veil = $('#overtureVeil');
    if (veil) veil.style.display = 'none';
  } else {
    if (!$('#globeWrap').hidden && globe?.supported) globe.start();
    if (stage3d?.supported) stage3d.start(() => audio.voiceLevels);
    if (!$('#starMapWrap').hidden && nebula?.supported) nebula.start();
  }
}

/* -------------------------------------------
   HERO: SEVEN REALMS, GLSL SKY, ARMILLARY & V1.1 WEATHER
------------------------------------------- */
function buildRealmPips() {
  const wrap = $('#realmPips');
  const localizedRealms = tr().realms || [];
  wrap.innerHTML = '';
  REALMS.forEach((realm, idx) => {
    const loc = localizedRealms[idx] || realm;
    const btn = document.createElement('button');
    btn.className = 'realm-pip' + (idx === 0 ? ' active' : '');
    btn.type = 'button';
    btn.style.setProperty('--pip-color', realm.accent);
    btn.title = loc.name;
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-label', `${realm.index} ${loc.name}`);
    btn.setAttribute('aria-selected', idx === 0 ? 'true' : 'false');
    btn.addEventListener('click', () => selectRealm(idx, true));
    wrap.appendChild(btn);
  });
}

function spawnRealmWave(color) {
  if (isLightMode) return;
  const wrap = $('#armillaryWrap');
  if (!wrap) return;
  const r = wrap.getBoundingClientRect();
  const wave = document.createElement('span');
  wave.className = 'realm-wave';
  wave.style.setProperty('--wave-color', color);
  wave.style.left = `${r.left + r.width * 0.5}px`;
  wave.style.top = `${r.top + r.height * 0.48}px`;
  document.body.appendChild(wave);
  window.setTimeout(() => wave.remove(), 1300);
}

function selectRealm(nextIndex, userTriggered = false) {
  const target = (nextIndex + REALMS.length) % REALMS.length;
  const dir = target === currentRealm ? 0 : nextIndex > currentRealm ? 1 : -1;
  currentRealm = target;
  const realm = REALMS[target];
  const loc = tr().realms?.[target] || realm;

  document.documentElement.style.setProperty('--ice', realm.accent);
  $('#realmIndex').textContent = `${realm.index} / 07`;
  $('#realmLatin').textContent = realm.latin;
  $('#realmName').textContent = loc.name;
  $('#realmVerse').textContent = loc.verse;
  $('#armillaryMotif').textContent = loc.motif;

  $$('.realm-pip').forEach((pip, i) => {
    const active = i === target;
    pip.classList.toggle('active', active);
    pip.setAttribute('aria-selected', active ? 'true' : 'false');
  });

  sky?.setRealm(realm, target);
  armillary?.setRealm(target);
  weather?.setRealm(target);

  if (dir !== 0 && !isLightMode) {
    realmFlip += dir;
    weather?.pulse(1.1);
    spawnRealmWave(realm.accent);
    if (armillary) {
      gsap.killTweensOf(armillary.anim);
      gsap
        .timeline()
        .to(armillary.anim, { phase: realmFlip * 0.88, duration: 1.35, ease: 'power3.inOut' }, 0)
        .to(armillary.anim, { burst: 1, duration: 0.34, ease: 'power2.out' }, 0)
        .to(armillary.anim, { burst: 0, duration: 0.95, ease: 'power2.out' }, 0.34);
    }
    gsap.killTweensOf(burstState);
    gsap.fromTo(burstState, { value: 1 }, { value: 0, duration: 1.2, ease: 'power2.out' });

    const targets = [$('#realmName'), $('#realmLatin'), $('#realmVerse'), $('#armillaryMotif')];
    anime.remove(targets);
    anime({
      targets,
      opacity: [0, 1],
      translateY: [dir * 12, 0],
      duration: 680,
      delay: anime.stagger(55),
      easing: 'easeOutCubic',
    });
  }

  if (userTriggered) {
    audio.playRealmChord(realm.chord);
  }
}

/* -------------------------------------------
   LIVE OSCILLOSCOPE & SPECTRUM CANVAS (V1.2!)
------------------------------------------- */
function drawOscilloscope(oscCanvas, energy, playing) {
  const ctx = oscCanvas.getContext('2d');
  if (!ctx) return;
  const W = oscCanvas.clientWidth;
  const H = oscCanvas.clientHeight;
  if (!W || !H) return;
  const dpr = getMaxPixelRatio(1.5);
  if (oscCanvas.width !== Math.round(W * dpr) || oscCanvas.height !== Math.round(H * dpr)) {
    oscCanvas.width = Math.round(W * dpr);
    oscCanvas.height = Math.round(H * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  // Subtle spectrum bars
  if (audio.freqData && (playing || energy > 0.01)) {
    const bins = 48;
    const bw = W / bins;
    ctx.fillStyle = 'rgba(143, 255, 228, 0.12)';
    for (let i = 0; i < bins; i++) {
      const val = audio.freqData[i] / 255;
      const bh = val * H * 0.78;
      ctx.fillRect(i * bw + 1, H - bh, Math.max(1, bw - 2), bh);
    }
  }

  // Luminous waveform ribbon
  const grad = ctx.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, 'rgba(222, 193, 142, 0.12)');
  grad.addColorStop(0.5, playing || energy > 0.015 ? '#8fffe4' : 'rgba(222, 193, 142, 0.45)');
  grad.addColorStop(1, 'rgba(222, 193, 142, 0.12)');
  ctx.strokeStyle = grad;
  ctx.lineWidth = 1.5;
  ctx.beginPath();

  const samples = audio.timeData;
  const pts = 96;
  for (let i = 0; i <= pts; i++) {
    const x = (i / pts) * W;
    let y = H * 0.5;
    if (samples && (playing || energy > 0.01)) {
      const si = Math.floor((i / pts) * (samples.length - 1));
      const v = (samples[si] - 128) / 128;
      y = H * 0.5 + v * H * 0.75;
    } else {
      y = H * 0.5 + Math.sin(i * 0.25 + performance.now() * 0.0014) * 2;
    }
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
}

function initWebGLStage() {
  const skyCanvas = $('#realmSky');
  const armCanvas = $('#armillaryCanvas');
  const armWrap = $('#armillaryWrap');
  const weatherCanvas = $('#weatherCanvas');
  const oscCanvas = $('#oscCanvas');
  const stage = $('#stage');

  $('#armillaryFallback').innerHTML = buildFallbackArmillarySvg();
  sky = new RealmBackdrop(skyCanvas, REALMS[0]);
  armillary = new ArmillarySphere(armCanvas, REALMS, (idx) => selectRealm(idx, true));
  weather = new WeatherParticles(weatherCanvas, stage, 0);

  if (!armillary.supported) armWrap.classList.add('is-fallback');

  stage.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const r = stage.getBoundingClientRect();
    sky?.setMouse((e.clientX - r.left) / r.width - 0.5, -((e.clientY - r.top) / r.height - 0.5));
    armillary?.setMouse((e.clientX - r.left) / r.width - 0.5, (e.clientY - r.top) / r.height - 0.5);
  });
  stage.addEventListener('pointerleave', () => {
    sky?.setMouse(0, 0);
    armillary?.setMouse(0, 0);
  });

  const ro = new ResizeObserver(() => {
    sky?.resize();
    armillary?.resize();
    globe?.resize();
    stage3d?.resize();
    nebula?.resize();
    verovioApi?.refreshBounds();
  });
  ro.observe(stage);
  ro.observe(armWrap);

  const visState = { hero: true, desk: true };
  const visObs = new IntersectionObserver(
    (entries) => {
      entries.forEach((e) => {
        if (e.target.id === 'opening') visState.hero = e.isIntersecting;
        if (e.target.id === 'desk') visState.desk = e.isIntersecting;
      });
    },
    { rootMargin: '140px 0px' }
  );
  ['opening', 'desk'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) visObs.observe(el);
  });

  const start = performance.now();
  let lastMs = start;
  const shouldDrawHero = createFrameLimiter(30);
  const scrollBox = $('#scoreScroll');
  const loop = (now) => {
    const t = (now - start) * 0.001;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastMs) * 0.001));
    lastMs = now;

    // Step audio engine every frame for smooth envelope/metering
    const { energy, dynamicLevel, silenceFactor, barIndex, beatInBar } = audio.step(dt);
    const drawFrame = shouldDrawHero(now);

    if (drawFrame && !isLightMode && !document.hidden) {
      if (!$('#finaleEpilogue').hidden && epilogueSnow) {
        epilogueSnow.forceSnow = true;
        epilogueSnow.render(t, dt, 0.72, 0.05);
      } else if (visState.hero) {
        sky?.render(t, energy, burstState.value, dynamicLevel, silenceFactor);
        armillary?.render(t, energy, audio.currentBeat / activeScore.totalBeats, dynamicLevel, silenceFactor, audio.voiceLevels);
        weather?.render(t, dt, silenceFactor, energy);
      }
    }

    if (visState.desk) {
      if (drawFrame) drawOscilloscope(oscCanvas, energy, audio.playing);
      if (audio.playing || audio.endingTail) {
        $('#scoreSeek').value = audio.currentBeat.toFixed(2);
        $('#time-readout').textContent = `Bar ${barIndex + 1}.${Math.floor(beatInBar)}`;
        $('#hud-bar').textContent = `${barIndex + 1} / ${activeScore.totalBars}`;
        $('#hud-chord').textContent = activeScore.chordLabels[barIndex] || 'Dm9';
        $('#hud-dyn').textContent = activeScore.barDynamics[barIndex] || 'pp';
        verovioApi?.updatePlayhead(audio.currentBeat, audio.playing, audio.endingTail);
        if (audio.playing && barIndex !== lastAnnouncedBar) {
          lastAnnouncedBar = barIndex;
          const srEl = $('#hud-sr-status');
          if (srEl) srEl.textContent = `Measure ${barIndex + 1}, ${activeScore.chordLabels[barIndex] || ''}`;
        }

        if (audio.playing && scrollBox.scrollWidth > scrollBox.clientWidth) {
          const ratio = verovioApi?.getPlayheadRatio
            ? verovioApi.getPlayheadRatio(audio.currentBeat)
            : audio.currentBeat / activeScore.totalBeats;
          const targetLeft = Math.max(0, ratio * scrollBox.scrollWidth - scrollBox.clientWidth * 0.42);
          scrollBox.scrollLeft += (targetLeft - scrollBox.scrollLeft) * 0.16;
        }
      }
    }

    // Floating mini player pill when scrolled past desk while playing
    const deskRect = $('#desk')?.getBoundingClientRect();
    if (deskRect) {
      $('#mini-player')?.classList.toggle('visible', audio.playing && deskRect.bottom < 70);
    }

    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

/* -------------------------------------------
   V1.2-STYLE VEROVIO 6.5.0 SCORE PLAYER
------------------------------------------- */
function initScoreDesk() {
  const container = $('#verovioContainer');
  const playBtn = $('#playBtn');
  const seek = $('#scoreSeek');
  const timeReadout = $('#time-readout');
  const pitchRow = $('#pitch-row');
  const partsWrap = $('#partToggles');
  const noteInfo = $('#note-info');

  let lastEngineText = '';
  const rebuildPitchChips = () => {
    pitchRow.replaceChildren();
    activeScore.dorianClasses.forEach((d) => {
      const el = document.createElement('span');
      el.className = 'pitch-chip';
      el.dataset.pc = String(d.pc);
      el.textContent = d.label;
      pitchRow.appendChild(el);
    });
  };
  rebuildPitchChips();

  const flashPitchClass = (midi) => {
    const shifted = ((midi + audio.transposeSemis) % 12 + 12) % 12;
    const chip = pitchRow.querySelector(`.pitch-chip[data-pc="${shifted}"]`);
    if (!chip) return;
    chip.classList.add('lit');
    clearTimeout(chip._t);
    chip._t = window.setTimeout(() => chip.classList.remove('lit'), 1250);
  };

  // Status badge for smplr + Versilian loading state
  const renderBadge = () => {
    const badge = $('#audio-engine-badge');
    if (badge && lastEngineText) {
      badge.textContent = `${lastEngineText} · ${activeScore.modeLabel}`;
    }
  };
  audio.onStatusChange = (txt) => {
    lastEngineText = txt;
    renderBadge();
  };

  const syncHudFromBeat = (beat) => {
    const clamped = Math.max(0, Math.min(activeScore.totalBeats, Number(beat) || 0));
    const isAtEnd = clamped >= activeScore.totalBeats - 0.001;
    const barIdx = Math.min(activeScore.totalBars - 1, Math.floor(clamped / 4));
    const beatNum = isAtEnd ? 4 : Math.floor((clamped % 4) + 1);
    $('#hud-bar').textContent = `${barIdx + 1} / ${activeScore.totalBars}`;
    $('#hud-chord').textContent = activeScore.chordLabels[barIdx] || 'Dm9';
    $('#hud-dyn').textContent = activeScore.barDynamics[barIdx] || 'pp';
    timeReadout.textContent = `Bar ${barIdx + 1}.${beatNum}`;
    seek.value = clamped.toFixed(2);
    verovioApi?.updatePlayhead(clamped, audio.playing, audio.endingTail);
  };

  const syncPlayButtons = (state) => {
    const sc = tr().score;
    const isPlay = state === 'playing';
    const isLoad = state === 'loading';
    playBtn.textContent = isLoad ? '…' : isPlay ? '❚❚' : '▶';
    playBtn.classList.toggle('is-playing', isPlay);
    playBtn.classList.toggle('is-loading', isLoad);
    playBtn.setAttribute('aria-pressed', isPlay ? 'true' : 'false');
    $('#mini-toggle').textContent = isPlay ? sc.mini.pause : sc.mini.play;
    const stateLabel = isLoad
      ? sc.state.loading
      : isPlay
        ? sc.state.playing
        : state === 'tail'
          ? sc.state.tail
          : state === 'ended'
            ? sc.state.idle
            : sc.state.paused;
    $('#silenceState').textContent = stateLabel;
    const srEl = $('#hud-sr-status');
    if (srEl) srEl.textContent = stateLabel;
    if (state === 'ended') {
      syncHudFromBeat(activeScore.totalBeats);
    }
    if (!isPlay) {
      $('#mini-player').classList.remove('visible');
    }
  };
  audio.onStateChange = syncPlayButtons;

  const formatAudition = (partId, midi, bar) => {
    const sc = tr().score;
    const pIdx = activeScore.partMeta.findIndex((p) => p.id === partId);
    const partLabel = sc.parts?.[pIdx] || activeScore.partMeta[pIdx]?.label || partId;
    const bassMidi = activeScore.bassByBar[bar] || 50;
    const shiftedMidi = midi + audio.transposeSemis;
    const shiftedBass = bassMidi + audio.transposeSemis;
    const trans = audio.transposeSemis !== 0 ? ` [${audio.transposeSemis > 0 ? '+' : ''}${audio.transposeSemis}]` : '';
    const interval = describeInterval(shiftedMidi, shiftedBass, currentLang);
    return (sc.audition || '{part} {note}')
      .replace('{part}', partLabel)
      .replace('{note}', midiToName(shiftedMidi))
      .replace('{trans}', trans)
      .replace('{bar}', String(bar))
      .replace('{chord}', activeScore.chordLabels[bar - 1] || '')
      .replace('{bass}', midiToName(shiftedBass))
      .replace('{interval}', interval);
  };

  const mountActiveScore = () => {
    verovioApi?.dispose?.();
    verovioApi = mountVerovioScore(container, {
      svgRaw: activeScore.svgRaw,
      score: activeScore,
      onScrub: (beat) => {
        audio.seek(beat);
        syncHudFromBeat(beat);
      },
      onNoteClick: (idx, ev) => {
        const [partId, , midi, , , bar] = ev;
        const meta = activeScore.partMeta.find((p) => p.id === partId);
        audio.previewNote(partId, midi, 1.85);
        verovioApi?.spawnBurst(idx, meta?.color || '#8fffe4');
        flashPitchClass(midi);
        weather?.pulse(0.65);
        noteInfo.textContent = formatAudition(partId, midi, bar);
      },
    });
    verovioApi?.setPartLabels(tr().score.staffLabels);
    verovioApi?.setMutedParts(audio.mutedParts);
    const titleEl = $('#scoreTitle');
    const mvLoc = tr().score.movements?.[activeScoreIdx];
    if (titleEl) titleEl.textContent = mvLoc?.title || activeScore.titleZh;
    const miniLbl = $('.mini-label');
    if (miniLbl) miniLbl.textContent = `${mvLoc?.tab || ''} · ${tr().score.mini.label}`;
    rebuildPitchChips();
    renderBadge();
    syncHudFromBeat(0);
    lastAnnouncedBar = -1;
  };

  // Multi-movement switcher (I. 初光 / II. 初融)
  const mvWrap = $('#movementTabs');
  const renderMovementTabs = () => {
    if (!mvWrap) return;
    const scLoc = tr().score;
    mvWrap.replaceChildren();
    SCORE_LIBRARY.forEach((sc, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mv-btn' + (idx === activeScoreIdx ? ' active' : '');
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', idx === activeScoreIdx ? 'true' : 'false');
      btn.textContent = scLoc.movements?.[idx]?.tab || sc.labelZh;
      btn.addEventListener('click', () => {
        if (idx === activeScoreIdx) return;
        activeScoreIdx = idx;
        activeScore = SCORE_LIBRARY[idx];
        audio.setScore(activeScore);
        mountActiveScore();
        renderMovementTabs();
        showToast(tr().score.movements?.[idx]?.tab || activeScore.labelZh);
      });
      mvWrap.appendChild(btn);
    });
  };
  renderMovementTabs();
  window.__misolRenderMovementTabs = renderMovementTabs;
  window.__misolRefreshScoreLang = () => {
    const scLoc = tr().score;
    const mvLoc = scLoc.movements?.[activeScoreIdx];
    const titleEl = $('#scoreTitle');
    if (titleEl) titleEl.textContent = mvLoc?.title || activeScore.titleZh;
    const miniLbl = $('.mini-label');
    if (miniLbl) miniLbl.textContent = `${mvLoc?.tab || ''} · ${scLoc.mini.label}`;
    verovioApi?.setPartLabels(scLoc.staffLabels);
    partsWrap.querySelectorAll('.v12-part-btn').forEach((b, i) => {
      if (scLoc.parts?.[i]) b.textContent = scLoc.parts[i];
    });
    renderMovementTabs();
  };

  $('#transposeSelect')?.addEventListener('change', (e) => {
    const semi = Number(e.target.value) || 0;
    audio.setTranspose(semi);
    const transLabels = tr().score.transpose || ['-2', '0', '+2'];
    showToast(semi < 0 ? transLabels[0] : semi > 0 ? transLabels[2] : transLabels[1]);
  });

  $('#exportSvgBtn')?.addEventListener('click', () => {
    const svgText = verovioApi?.getExportSvg?.();
    if (!svgText) return;
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeScore.filename || 'misol-score.svg';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(tr().score.exportedToast);
  });

  mountActiveScore();

  audio.onNoteFired = (idx, ev) => {
    const [partId, , midi] = ev;
    const meta = activeScore.partMeta.find((p) => p.id === partId);
    if (!audio.mutedParts.has(partId)) {
      verovioApi?.spawnBurst(idx, meta?.color || '#8fffe4');
      flashPitchClass(midi);
      weather?.pulse(0.35 + audio.dynamicLevel * 0.45);
    }
  };

  // Part mute/solo pills (Click = Mute, Shift+Click or Double-Click = Solo)
  const syncPartBtns = () => {
    partsWrap.querySelectorAll('.v12-part-btn').forEach((b) => {
      const muted = audio.mutedParts.has(b.dataset.part);
      b.classList.toggle('muted', muted);
      b.setAttribute('aria-pressed', muted ? 'false' : 'true');
    });
    verovioApi?.setMutedParts(audio.mutedParts);
  };
  PRELUDE_SCORE.partMeta.forEach((p, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'v12-part-btn';
    btn.dataset.part = p.id;
    btn.setAttribute('aria-pressed', 'true');
    btn.style.setProperty('--p-color', p.color);
    btn.textContent = tr().score.parts?.[idx] || p.label;
    btn.addEventListener('click', (e) => {
      if (e.shiftKey) {
        const soloed = audio.soloPart(p.id);
        showToast(soloed ? `Solo · ${tr().score.parts?.[idx] || p.label}` : 'Tutti');
      } else {
        audio.toggleMute(p.id);
      }
      syncPartBtns();
    });
    btn.addEventListener('dblclick', () => {
      const soloed = audio.soloPart(p.id);
      showToast(soloed ? `Solo · ${tr().score.parts?.[idx] || p.label}` : 'Tutti');
      syncPartBtns();
    });
    partsWrap.appendChild(btn);
  });

  // Transport controls
  playBtn.addEventListener('click', () => audio.togglePlay());
  $('#mini-toggle').addEventListener('click', () => audio.togglePlay());
  $('#mini-jump').addEventListener('click', () => $('#desk').scrollIntoView({ behavior: 'smooth' }));

  $('#reset-score').addEventListener('click', () => {
    audio.reset();
    syncHudFromBeat(0);
    showToast('Bar 1.1');
  });

  seek.addEventListener('input', () => {
    const b = Number(seek.value);
    audio.seek(b);
    syncHudFromBeat(b);
  });

  $('#masterVol').addEventListener('input', (e) => audio.setVolume(e.target.value));

  $('#bpm-toggle').addEventListener('click', (e) => {
    const next = audio.bpm === 66 ? 76 : 66;
    audio.setBpm(next);
    e.currentTarget.textContent = next === 66 ? 'Andante 66' : 'Moderato 76';
    e.currentTarget.setAttribute('aria-pressed', next === 76 ? 'true' : 'false');
    showToast(`${next} BPM`);
  });

  $('#tuning-toggle').addEventListener('click', (e) => {
    const next = audio.tuningA === 442 ? 440 : 442;
    audio.setTuning(next);
    e.currentTarget.textContent = `A = ${next} Hz`;
    e.currentTarget.setAttribute('aria-pressed', next === 442 ? 'true' : 'false');
    showToast(`A = ${next} Hz`);
  });

  $('#articulation-toggle')?.addEventListener('click', (e) => {
    const next = audio.articulation === 'sus' ? 'short' : 'sus';
    audio.setArticulation(next);
    const scLoc = tr().score;
    e.currentTarget.textContent = next === 'short' ? scLoc.short : scLoc.bow;
    e.currentTarget.classList.toggle('active', next === 'short');
    e.currentTarget.setAttribute('aria-pressed', next === 'short' ? 'true' : 'false');
    showToast(next === 'short' ? scLoc.short : scLoc.bow);
  });

  $('#hallSelect').addEventListener('change', (e) => {
    audio.applyHallMode(e.target.value);
  });

  $('#loop-toggle').addEventListener('click', (e) => {
    const next = !audio.loop;
    audio.setLoop(next);
    const scLoc = tr().score;
    e.currentTarget.textContent = next ? scLoc.loopOn : scLoc.loopOff;
    e.currentTarget.classList.toggle('active', next);
    e.currentTarget.setAttribute('aria-pressed', next ? 'true' : 'false');
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && audio.playing) audio.pause();
  });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && !$('#finaleEpilogue').hidden) {
      closeEpilogue();
      return;
    }
    const tag = document.activeElement?.tagName;
    if (tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT' || tag === 'BUTTON') return;
    if (e.code === 'Space' && $('#finaleEpilogue').hidden) {
      e.preventDefault();
      audio.togglePlay();
    } else if (e.key.toLowerCase() === 'r' && $('#finaleEpilogue').hidden) {
      audio.reset();
      syncHudFromBeat(0);
    } else if (e.code === 'ArrowRight' && window.scrollY < window.innerHeight * 0.7) {
      selectRealm(currentRealm + 1, true);
    } else if (e.code === 'ArrowLeft' && window.scrollY < window.innerHeight * 0.7) {
      selectRealm(currentRealm - 1, true);
    }
  });
}

/* -------------------------------------------
   01 / CHRONICLE (Horizontal Diamond Timeline)
------------------------------------------- */
function initChronicle() {
  $('#hallBackdropImg').src = HALL_IMAGE;
}

/* -------------------------------------------
   02 / PERFORMANCES 3D FLIP CARDS
------------------------------------------- */
function initPerformances() {
  const showList = $('#showList');
  const buildCardMarkup = (p, idx) => {
    const loc = tr().concert?.items?.[idx] || p;
    const flipHint = tr().concert?.flipHint || '翻面詳情 ↻';
    const backHint = tr().concert?.backHint || '返回 ↺';
    return `
    <button type="button" class="flip-card" data-idx="${idx}" data-year="${escapeHtml(p.year)}" aria-pressed="false" aria-label="${escapeHtml(p.date)} ${escapeHtml(loc.title)}">
      <span class="flip-inner">
        <span class="flip-face flip-front">
          <span class="flip-top-row">
            <span class="flip-date">${escapeHtml(p.date)}</span>
            <span class="flip-serial">${escapeHtml(p.serial)}</span>
          </span>
          <h3 class="flip-title">${escapeHtml(loc.title)}</h3>
          <span class="flip-bottom-row">
            <span class="flip-cat">${escapeHtml(loc.category)}</span>
            <span class="flip-hint flip-hint-front">${escapeHtml(flipHint)}</span>
          </span>
        </span>
        <span class="flip-face flip-back">
          <span class="flip-top-row">
            <span class="flip-date">${escapeHtml(p.date)}</span>
            <span class="flip-serial flip-era">${escapeHtml(loc.era)}</span>
          </span>
          <p class="flip-back-note">${escapeHtml(loc.note)}</p>
          <span class="flip-bottom-row">
            <span class="flip-back-archive">${escapeHtml(loc.archiveHint)}</span>
            <span class="flip-hint flip-hint-back">${escapeHtml(backHint)}</span>
          </span>
        </span>
      </span>
    </button>`;
  };
  showList.innerHTML = PERFORMANCES.map((p, idx) => buildCardMarkup(p, idx)).join('');

  window.__misolRefreshPerformancesLang = () => {
    const c = tr().concert;
    if (!c) return;
    $$('#showList .flip-card').forEach((card, idx) => {
      const p = PERFORMANCES[idx];
      const loc = c.items?.[idx] || p;
      card.setAttribute('aria-label', `${p.date} ${loc.title}`);
      const set = (sel, val) => { const el = card.querySelector(sel); if (el) el.textContent = val; };
      set('.flip-title', loc.title);
      set('.flip-cat', loc.category);
      set('.flip-hint-front', c.flipHint);
      set('.flip-era', loc.era);
      set('.flip-back-note', loc.note);
      set('.flip-back-archive', loc.archiveHint);
      set('.flip-hint-back', c.backHint);
    });
    const filterAll = $('#showFilter button');
    if (filterAll) filterAll.textContent = c.filterAll;
  };

  showList.addEventListener('click', (e) => {
    const card = e.target.closest('.flip-card');
    if (!card) return;
    const flipped = card.classList.toggle('is-flipped');
    card.setAttribute('aria-pressed', flipped ? 'true' : 'false');
  });
  showList.addEventListener('pointermove', (e) => {
    if (isLightMode || e.pointerType !== 'mouse') return;
    const card = e.target.closest('.flip-card');
    if (!card) return;
    const r = card.getBoundingClientRect();
    card.style.setProperty('--ry', `${(((e.clientX - r.left) / r.width) - 0.5) * 9}deg`);
    card.style.setProperty('--rx', `${(0.5 - ((e.clientY - r.top) / r.height)) * 9}deg`);
  });
  showList.addEventListener('pointerout', (e) => {
    const card = e.target.closest('.flip-card');
    if (card && !card.contains(e.relatedTarget)) {
      card.style.removeProperty('--rx');
      card.style.removeProperty('--ry');
    }
  });

  const years = ['all', '2025', '2024', '2023'];
  const filterWrap = $('#showFilter');
  years.forEach((y, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = i === 0 ? (tr().concert?.filterAll || '全部') : y;
    btn.className = i === 0 ? 'active' : '';
    btn.addEventListener('click', () => {
      $$('#showFilter button').forEach((b) => b.classList.toggle('active', b === btn));
      const cards = $$('.flip-card');
      cards.forEach((card) => {
        card.style.display = i === 0 || card.dataset.year === y ? '' : 'none';
      });
      if (!isLightMode) {
        anime({
          targets: cards.filter((c) => c.style.display !== 'none'),
          opacity: [0, 1],
          translateY: [14, 0],
          delay: anime.stagger(50),
          duration: 460,
          easing: 'easeOutCubic',
        });
      }
    });
    filterWrap.appendChild(btn);
  });
}

/* -------------------------------------------
   03 / VOICES: ARCHITECTURAL 3D WEDGE SEATING
------------------------------------------- */
function selectVoice(idx, audition = false) {
  activeChair = idx;
  const v = VOICES[idx];
  const vDict = tr().voices;
  const vLoc = vDict?.items?.[idx] || v;
  $$('#chairTabs button[data-voice-idx]').forEach((b) => {
    b.classList.toggle('active', Number(b.dataset.voiceIdx) === idx);
  });

  const auditionText = (vDict?.auditionBtn || '試聽{name}單音 ♪').replace('{name}', vLoc.name);
  const soloText = (vDict?.soloBtn || '至總譜獨奏{name} ↑').replace('{name}', vLoc.name);
  const canAudition = Boolean(v.audioPart);
  const canSolo = Boolean(v.scorePartId);

  const bio = $('#voiceBio');
  bio.innerHTML = `
    <div class="voice-card-header">
      <h3>${escapeHtml(vLoc.person)}</h3>
      <span class="voice-card-meta">${escapeHtml(v.latin)}${v.range ? ` · ${escapeHtml(v.range)}` : ''}</span>
    </div>
    <p>${escapeHtml(vLoc.desc)}</p>
    <p class="voice-tip">${escapeHtml(vLoc.tip)}</p>
    <span class="voice-ring-badge">✧ ${escapeHtml(vLoc.ringHint)}</span>
    ${
      canAudition || canSolo
        ? `<div class="voice-actions">
            ${canAudition ? `<button type="button" class="text-link" id="auditionVoiceBtn">${escapeHtml(auditionText)}</button>` : ''}
            ${canSolo ? `<button type="button" class="text-link" id="isolateVoiceBtn">${escapeHtml(soloText)}</button>` : ''}
          </div>`
        : ''
    }
  `;

  const triggerAudition = () => {
    if (v.audioPart === 'glass') {
      audio.playRealmChord(['D4', 'A4', 'E5', 'F5']);
    } else if (v.audioPart && v.demoMidi) {
      audio.previewNote(v.audioPart, v.demoMidi, 1.55);
    }
  };

  if (canAudition) {
    $('#auditionVoiceBtn')?.addEventListener('click', triggerAudition);
  }
  if (canSolo) {
    $('#isolateVoiceBtn')?.addEventListener('click', () => {
      audio.soloPart(v.scorePartId);
      $$('#partToggles .v12-part-btn').forEach((b) => b.classList.toggle('muted', audio.mutedParts.has(b.dataset.part)));
      verovioApi?.setMutedParts(audio.mutedParts);
      $('#desk').scrollIntoView({ behavior: 'smooth' });
      showToast(`Solo · ${vLoc.name}`);
    });
  }

  stage3d?.selectVoice(idx);
  buildSeatingSvg($('#seatSvg'), VOICES, idx, audio.voiceLevels);

  if (audition && canAudition) triggerAudition();
  if (!isLightMode) {
    anime({
      targets: bio.children,
      opacity: [0, 1],
      translateY: [8, 0],
      delay: anime.stagger(35),
      duration: 380,
      easing: 'easeOutCubic',
    });
  }
}

function initVoices() {
  const wrap = $('#chairTabs');
  wrap.classList.add('chair-groups');
  wrap.replaceChildren();

  const makeVoiceBtn = (v, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.voiceIdx = String(i);
    btn.textContent = tr().voices?.items?.[i]?.name || v.name;
    btn.addEventListener('click', () => selectVoice(i, Boolean(v.audioPart)));
    return btn;
  };

  // Conductor row
  const condRow = document.createElement('div');
  condRow.className = 'chair-group';
  const condLabel = document.createElement('span');
  condLabel.className = 'chair-family-label';
  condLabel.textContent = 'Podium';
  const condPills = document.createElement('div');
  condPills.className = 'chair-pills';
  condPills.appendChild(makeVoiceBtn(VOICES[0], 0));
  condRow.append(condLabel, condPills);
  wrap.appendChild(condRow);

  // Full Symphony family rows
  VOICE_FAMILIES.forEach((fam) => {
    const row = document.createElement('div');
    row.className = 'chair-group';
    const label = document.createElement('span');
    label.className = 'chair-family-label';
    label.dataset.familyId = fam.id;
    label.textContent = tr().voices?.families?.[fam.id] || fam.label;
    const pills = document.createElement('div');
    pills.className = 'chair-pills';
    VOICES.forEach((v, i) => {
      if (v.family === fam.id) pills.appendChild(makeVoiceBtn(v, i));
    });
    row.append(label, pills);
    wrap.appendChild(row);
  });

  const stageWrap = $('#stage3dWrap');
  stage3d = new OrchestraStage3D($('#stage3dCanvas'), $('#stage3dLabels'), VOICES, selectVoice);
  if (!stage3d.supported) {
    stageWrap.classList.add('is-fallback');
  } else if (!isLightMode) {
    const obs = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting && !isLightMode) stage3d.start(() => audio.voiceLevels);
        else stage3d.stop();
      });
    }, { rootMargin: '100px 0px' });
    obs.observe(stageWrap);
  }

  selectVoice(0, false);
}

/* -------------------------------------------
   04 / PROJECTS SHOWCASE
------------------------------------------- */
function selectProject(idx) {
  activeProjectIdx = idx;
  const p = PROJECTS[idx];
  const pDict = tr().projects;
  const pLoc = pDict?.items?.[idx] || p;
  $$('#projectTabs button').forEach((b, i) => b.classList.toggle('active', i === idx));

  const img = $('#projectImg');
  clearTimeout(projectImgTimer);
  img.style.opacity = '0.25';
  projectImgTimer = window.setTimeout(() => {
    img.src = p.image;
    img.alt = p.imageAlt;
    img.style.opacity = '1';
  }, 120);

  $('#projectCaption').innerHTML = `<span>${escapeHtml(p.latin)}</span><span>${escapeHtml(pLoc.status)}</span>`;
  const body = $('#projectBody');
  body.innerHTML = `
    <span class="project-status">${escapeHtml(pLoc.status)}</span>
    <h3>${escapeHtml(pLoc.tab)}</h3>
    <span class="project-latin">${escapeHtml(p.latin)}</span>
    <p>${escapeHtml(pLoc.body)}</p>
    <p class="project-meta">${escapeHtml(pLoc.meta)}</p>
    <p>${escapeHtml(pLoc.note)}</p>
    <div class="project-cta-row">
      <a href="#join" class="project-cta">${escapeHtml(pDict?.cta || '洽談合作 ↗')}</a>
      ${idx === 0 ? `<a href="./repertoire.html" class="project-cta project-cta-secondary">${escapeHtml(pDict?.repertoireCta || '開啟靜影書殿 · 曲目星圖 ↗')}</a>` : ''}
    </div>
  `;

  if (!isLightMode) {
    anime({
      targets: body.children,
      opacity: [0, 1],
      translateY: [10, 0],
      delay: anime.stagger(45),
      duration: 480,
      easing: 'easeOutCubic',
    });
  }
}

function initProjects() {
  const wrap = $('#projectTabs');
  PROJECTS.forEach((p, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = tr().projects?.items?.[i]?.tab || p.tab;
    btn.addEventListener('click', () => selectProject(i));
    wrap.appendChild(btn);
  });
  $('#projectImg').src = PROJECTS[0].image;
  $('#projectImg').alt = PROJECTS[0].imageAlt;
  selectProject(0);
}

/* -------------------------------------------
   05 / CRISP 3D CONSTELLATION & V1.0 GLOBE
------------------------------------------- */
function initConstellation() {
  const getNodeLoc = (idx) => tr().friends?.nodes?.[idx] || CONSTELLATION_NODES[idx];

  $('#starMapSvg').innerHTML = buildConstellationSvg();
  const nodeWrap = $('#starNodes');
  const posFallback = [[50, 48], [19, 28], [81, 62], [32, 80]];
  CONSTELLATION_NODES.forEach((node, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'star-node' + (node.primary ? ' is-primary' : '');
    btn.style.left = `${posFallback[idx][0]}%`;
    btn.style.top = `${posFallback[idx][1]}%`;
    btn.textContent = getNodeLoc(idx).name;
    btn.addEventListener('click', () => {
      $$('.star-node').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      $('#atlasInfo').textContent = getNodeLoc(idx).detail;
    });
    nodeWrap.appendChild(btn);
  });

  const starWrap = $('#starMapWrap');
  nebula = new NebulaCloud3D($('#nebulaCanvas'), $('#nebulaLabels'), CONSTELLATION_NODES, (node) => {
    const idx = CONSTELLATION_NODES.findIndex((n) => n.id === node.id);
    $('#atlasInfo').textContent = idx >= 0 ? getNodeLoc(idx).detail : node.detail;
  });
  if (!nebula.supported) {
    starWrap.classList.add('is-fallback');
  } else {
    const nebObs = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting && !isLightMode && !starWrap.hidden) nebula.start();
        else nebula.stop();
      });
    }, { rootMargin: '100px 0px' });
    nebObs.observe(starWrap);
  }

  const globeCanvas = $('#globeCanvas');
  let globePromise = null;
  let pendingGlobeFilter = 'all';
  let pendingGlobeFocusId = null;
  const ensureGlobe = async () => {
    if (globe) return globe;
    if (!globePromise) {
      globePromise = import('./webgl/tourGlobe.js')
        .then(({ TourGlobe }) => {
          globe = new TourGlobe(globeCanvas, GLOBE_LOCATIONS, MEMBER_REGIONS, FORMER_MEMBER_REGIONS);
          if (!globe.supported) {
            globeCanvas.parentElement.classList.add('is-fallback');
          } else {
            globe.setFilter(pendingGlobeFilter);
            if (pendingGlobeFocusId) globe.focusById(pendingGlobeFocusId);
            globe.resize();
          }
          return globe;
        })
        .catch((err) => {
          console.warn('TourGlobe lazy load fallback:', err);
          globeCanvas.parentElement.classList.add('is-fallback');
          return null;
        });
    }
    return globePromise;
  };

  const allGlobeLocs = [...GLOBE_LOCATIONS, ...MEMBER_REGIONS, ...FORMER_MEMBER_REGIONS];
  const renderFallback = () => {
    renderFallbackGlobe($('#globeFallback'), allGlobeLocs, fallbackGlobeState.focus, fallbackGlobeState.lon, fallbackGlobeState.lat);
  };
  renderFallback();

  const selectGlobeLoc = (loc, locLabel, kind) => {
    fallbackGlobeState.focus = allGlobeLocs.indexOf(loc);
    fallbackGlobeState.lon = loc.lon;
    fallbackGlobeState.lat = loc.lat;
    pendingGlobeFocusId = loc.id;
    $$('#globeControls .city-btn').forEach((b) => b.classList.toggle('active', b.dataset.id === loc.id));
    if (currentLang === 'zh-Hant') {
      $('#atlasInfo').textContent = loc.detail;
    } else {
      const f = tr().friends;
      const groupText = kind === 'former' ? f.formerLabel : kind === 'member' ? f.memberLabel : f.cityLabel;
      $('#atlasInfo').textContent = `${locLabel} (${loc.latin}) — ${groupText}`;
    }
    if (globe) globe.focusById(loc.id);
    else ensureGlobe();
    renderFallback();
  };

  GLOBE_LOCATIONS.forEach((loc, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'city-btn';
    btn.dataset.id = loc.id;
    btn.textContent = tr().friends?.cities?.[idx] || loc.name;
    btn.addEventListener('click', () => selectGlobeLoc(loc, tr().friends?.cities?.[idx] || loc.name, 'footprint'));
    $('#globeCityButtons').appendChild(btn);
  });

  MEMBER_REGIONS.forEach((loc, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'city-btn is-member';
    btn.dataset.id = loc.id;
    btn.textContent = tr().friends?.members?.[idx] || loc.name;
    btn.addEventListener('click', () => selectGlobeLoc(loc, tr().friends?.members?.[idx] || loc.name, 'member'));
    $('#globeMemberButtons').appendChild(btn);
  });

  FORMER_MEMBER_REGIONS.forEach((loc, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'city-btn is-former';
    btn.dataset.id = loc.id;
    btn.textContent = tr().friends?.former?.[idx] || loc.name;
    btn.addEventListener('click', () => selectGlobeLoc(loc, tr().friends?.former?.[idx] || loc.name, 'former'));
    $('#globeFormerButtons')?.appendChild(btn);
  });

  $$('.legend-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      pendingGlobeFilter = btn.dataset.filter;
      $$('.legend-btn').forEach((b) => b.classList.toggle('active', b === btn));
      globe?.setFilter(pendingGlobeFilter);
    });
  });

  const atlasWrap = $('#atlasTabs');
  const initialTabs = tr().friends?.tabs || ['友團星象', '團史地球儀'];
  initialTabs.forEach((label, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    btn.className = i === 0 ? 'active' : '';
    btn.addEventListener('click', async () => {
      $$('#atlasTabs button').forEach((b) => b.classList.toggle('active', b === btn));
      const isGlobe = i === 1;
      starWrap.hidden = isGlobe;
      $('#globeWrap').hidden = !isGlobe;
      $('#globeControls').hidden = !isGlobe;

      if (isGlobe) {
        nebula?.stop();
        $('#atlasInfo').textContent = tr().friends?.globeIntro || '';
        renderFallback();
        const g = await ensureGlobe();
        if (g?.supported && !$('#globeWrap').hidden) {
          g.resize();
          if (!isLightMode) g.start();
        }
      } else {
        globe?.stop();
        $('#atlasInfo').textContent = tr().friends?.nebulaIntro || '';
        nebula?.resize();
        if (!isLightMode && nebula?.supported) nebula.start();
      }
    });
    atlasWrap.appendChild(btn);
  });

  window.__misolRefreshAtlasLang = () => {
    const f = tr().friends;
    if (!f) return;
    $$('#atlasTabs button').forEach((b, i) => { if (f.tabs?.[i]) b.textContent = f.tabs[i]; });
    const isGlobe = !$('#globeWrap').hidden;
    $('#atlasInfo').textContent = isGlobe ? f.globeIntro : f.nebulaIntro;
    const hints = $$('#friends .globe-hint');
    if (hints[0]) hints[0].textContent = f.nebulaHint;
    if (hints[1]) hints[1].textContent = f.globeHint;
    const legendBtns = $$('.legend-btn');
    if (legendBtns[0] && f.legend?.[0]) legendBtns[0].textContent = f.legend[0];
    if (legendBtns[1] && f.legend?.[1]) legendBtns[1].innerHTML = `<i class="dot-gold"></i> ${escapeHtml(f.legend[1])}`;
    if (legendBtns[2] && f.legend?.[2]) legendBtns[2].innerHTML = `<i class="dot-jade"></i> ${escapeHtml(f.legend[2])}`;
    if (legendBtns[3] && f.legend?.[3]) legendBtns[3].innerHTML = `<i class="dot-lavender"></i> ${escapeHtml(f.legend[3])}`;
    const cityLabels = $$('#globeControls .city-label');
    if (cityLabels[0]) cityLabels[0].textContent = f.cityLabel;
    if (cityLabels[1]) cityLabels[1].textContent = f.memberLabel;
    if (cityLabels[2]) cityLabels[2].textContent = f.formerLabel;
    $$('#globeCityButtons .city-btn').forEach((b, i) => { if (f.cities?.[i]) b.textContent = f.cities[i]; });
    $$('#globeMemberButtons .city-btn').forEach((b, i) => { if (f.members?.[i]) b.textContent = f.members[i]; });
    $$('#globeFormerButtons .city-btn').forEach((b, i) => { if (f.former?.[i]) b.textContent = f.former[i]; });
    $$('#nebulaLabels .nebula-node-btn').forEach((b, i) => { if (f.nodes?.[i]?.name) b.textContent = f.nodes[i].name; });
    $$('#starNodes .star-node').forEach((b, i) => { if (f.nodes?.[i]?.name) b.textContent = f.nodes[i].name; });
  };
}

/* -------------------------------------------
   06 / CONTACT DRAFTS
------------------------------------------- */
let selectIntentGlobal = () => {};

function initContact() {
  const tabs = $('#intentTabs');
  const area = $('#draftTextarea');
  const status = $('#copyStatus');
  const latin = $('#intentLatin');

  const selectIntent = (i) => {
    activeDraft = i;
    $$('#intentTabs button').forEach((b, k) => b.classList.toggle('active', k === i));
    area.value = draftValues[i];
    latin.textContent = CONTACT_DRAFTS[i].latin;
    status.textContent = '';
  };
  selectIntentGlobal = selectIntent;

  CONTACT_DRAFTS.forEach((d, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = tr().contact?.intents?.[i]?.label || d.label;
    btn.addEventListener('click', () => selectIntent(i));
    tabs.appendChild(btn);
  });

  area.addEventListener('input', () => {
    draftValues[activeDraft] = area.value;
    draftDirty[activeDraft] = true;
    status.textContent = '';
  });

  $('#copyDraftBtn').addEventListener('click', async () => {
    const c = tr().contact;
    try {
      await navigator.clipboard.writeText(area.value);
      status.textContent = c?.copied || '已複製到剪貼簿';
    } catch {
      area.select();
      status.textContent = c?.copyFallback || '文字已選取，請按 Ctrl / ⌘ + C 複製';
    }
  });

  window.__misolRefreshContactLang = () => {
    const intents = tr().contact?.intents || [];
    $$('#intentTabs button').forEach((b, i) => {
      if (intents[i]?.label) b.textContent = intents[i].label;
    });
    intents.forEach((it, i) => {
      if (!draftDirty[i] && it.template) {
        draftValues[i] = it.template;
      }
    });
    area.value = draftValues[activeDraft];
  };

  selectIntent(0);
}

/* -------------------------------------------
   EASTER EGG: ANCIENT SNOW-RUIN 7-RING FINALE
------------------------------------------- */
function trapEpilogueFocus(e) {
  if (e.code === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    closeEpilogue();
    return;
  }
  if (e.key !== 'Tab') return;
  const el = $('#finaleEpilogue');
  if (!el || el.hidden) return;
  const focusables = Array.from(el.querySelectorAll('button, [href], [tabindex]:not([tabindex="-1"])')).filter(
    (node) => !node.disabled && node.offsetParent !== null
  );
  if (!focusables.length) return;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

function openEpilogue() {
  const el = $('#finaleEpilogue');
  if (!el) return;
  clearTimeout(epilogueCloseTimer);
  clearTimeout(epilogueAutoTimer);
  if (!el.hidden && el.classList.contains('is-open')) return;

  lastFocusedBeforeEpilogue = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  if (audio.playing || audio.endingTail) {
    audio.pause({ keepGlass: true, immediate: true });
  }
  el.hidden = false;
  document.body.classList.add('epilogue-active');
  document.documentElement.style.overflow = 'hidden';
  requestAnimationFrame(() => {
    el.classList.add('is-open');
    $('#closeEpilogueBtn')?.focus({ preventScroll: true });
  });
  audio.playGlassHarpFinale();
}

function closeEpilogue() {
  const el = $('#finaleEpilogue');
  if (!el || el.hidden) return;
  clearTimeout(epilogueCloseTimer);
  audio.stopGlassVoices?.('finale');
  el.classList.remove('is-open');
  document.body.classList.remove('epilogue-active');
  document.documentElement.style.overflow = '';
  epilogueCloseTimer = window.setTimeout(() => {
    el.hidden = true;
    lastFocusedBeforeEpilogue?.focus?.({ preventScroll: true });
    lastFocusedBeforeEpilogue = null;
  }, 620);
}

function initEpilogue() {
  $('#finaleRuinsImg').src = FINALE_RUINS_IMAGE;
  epilogueSnow = new WeatherParticles($('#epilogueSnowCanvas'), $('#finaleEpilogue'), 0);
  epilogueSnow.forceSnow = true;

  $('#finaleEpilogue')?.addEventListener('keydown', trapEpilogueFocus);
  $('#openEpilogueBtn')?.addEventListener('click', openEpilogue);
  $('#footerEpilogueBtn')?.addEventListener('click', openEpilogue);
  $('#closeEpilogueBtn')?.addEventListener('click', closeEpilogue);

  $$('#epilogueActions button').forEach((btn) => {
    btn.addEventListener('click', () => {
      const act = btn.dataset.epilogue;
      if (act === 'listen') {
        audio.playGlassHarpFinale();
        epilogueSnow?.pulse(0.8);
      } else if (act === 'join') {
        closeEpilogue();
        selectIntentGlobal(0);
        document.getElementById('join')?.scrollIntoView({ behavior: 'smooth' });
      } else if (act === 'invite') {
        closeEpilogue();
        selectIntentGlobal(1);
        document.getElementById('join')?.scrollIntoView({ behavior: 'smooth' });
      }
    });
  });

  // Only auto-reveal epilogue when visitor deliberately reaches the very bottom of the page
  const isAtPageBottom = () =>
    window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 28;
  const sentinel = $('#epilogueSentinel');
  if (sentinel) {
    const obs = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          epilogueSentinelInView = e.isIntersecting;
          if (!e.isIntersecting) {
            clearTimeout(epilogueAutoTimer);
            return;
          }
          if (!epilogueOpenedOnce && window.scrollY > 1200 && isAtPageBottom()) {
            clearTimeout(epilogueAutoTimer);
            epilogueAutoTimer = window.setTimeout(() => {
              const activeEl = document.activeElement;
              const userBusyInContact = activeEl && activeEl.closest?.('#join, footer');
              if (epilogueSentinelInView && !epilogueOpenedOnce && isAtPageBottom() && !userBusyInContact) {
                epilogueOpenedOnce = true;
                openEpilogue();
              }
            }, 2600);
          }
        });
      },
      { threshold: 0.9 }
    );
    obs.observe(sentinel);
    window.addEventListener(
      'scroll',
      () => {
        if (epilogueOpenedOnce || !isAtPageBottom() || window.scrollY <= 1200) return;
        clearTimeout(epilogueAutoTimer);
        epilogueAutoTimer = window.setTimeout(() => {
          const activeEl = document.activeElement;
          const userBusyInContact = activeEl && activeEl.closest?.('#join, footer');
          if (!epilogueOpenedOnce && isAtPageBottom() && !userBusyInContact) {
            epilogueOpenedOnce = true;
            openEpilogue();
          }
        }, 2600);
      },
      { passive: true }
    );
  }
}

/* -------------------------------------------
   CHROME, CURSOR & CHOREOGRAPHY
------------------------------------------- */
function initChrome() {
  const header = $('#top');
  const navToggle = $('#navToggle');
  const nav = $('#siteNav');

  const onScroll = () => {
    header.classList.toggle('scrolled', window.scrollY > 40);
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    $('#railFill').style.height = `${Math.min(100, Math.max(0, (window.scrollY / maxScroll) * 100))}%`;
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  navToggle.addEventListener('click', () => {
    const open = nav.classList.toggle('open');
    navToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  $$('#siteNav a').forEach((a) =>
    a.addEventListener('click', () => {
      nav.classList.remove('open');
      navToggle.setAttribute('aria-expanded', 'false');
    })
  );

  $('#ambientToggle').addEventListener('click', async (e) => {
    audio.ambientEnabled = !audio.ambientEnabled;
    e.currentTarget.setAttribute('aria-pressed', audio.ambientEnabled ? 'true' : 'false');
    if (audio.ambientEnabled) await audio.playRealmChord(REALMS[currentRealm].chord);
  });

  const sections = ['opening', 'history', 'concert', 'voices', 'projects', 'friends', 'join'];
  const parchmentSections = new Set(['history', 'projects']);
  const railEl = $('#movementRail');
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          const id = entry.target.id;
          $$('.rail-dot').forEach((dot) => dot.classList.toggle('active', dot.dataset.section === id));
          railEl?.classList.toggle('on-parchment', parchmentSections.has(id));
        }
      });
    },
    { threshold: 0.35 }
  );
  sections.forEach((id) => {
    const el = document.getElementById(id);
    if (el) observer.observe(el);
  });

  const dot = $('#cursorDot');
  const ring = $('#cursorRing');
  if (window.matchMedia('(hover: hover) and (pointer: fine)').matches && !isLightMode) {
    let rx = 0, ry = 0, tx = 0, ty = 0, visible = false;
    const follow = () => {
      rx += (tx - rx) * 0.2;
      ry += (ty - ry) * 0.2;
      ring.style.transform = `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -50%)`;
      if (Math.hypot(tx - rx, ty - ry) > 0.45 && visible) {
        cursorRafId = requestAnimationFrame(follow);
      } else {
        cursorRafId = 0;
      }
    };
    window.addEventListener('pointermove', (e) => {
      tx = e.clientX;
      ty = e.clientY;
      dot.style.transform = `translate3d(${tx}px, ${ty}px, 0) translate(-50%, -50%)`;
      if (!visible) {
        visible = true;
        rx = tx;
        ry = ty;
        ring.style.transform = `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -50%)`;
        dot.style.opacity = '1';
        ring.style.opacity = '1';
      }
      const interactive = e.target.closest('a, button, summary, select, input, .flip-card, g.note, .era-col, #armillaryCanvas, #stage3dCanvas, #nebulaCanvas, #globeCanvas');
      ring.classList.toggle('is-hover', Boolean(interactive));
      if (!cursorRafId) cursorRafId = requestAnimationFrame(follow);
    }, { passive: true });
    document.addEventListener('mouseleave', () => {
      dot.style.opacity = '0';
      ring.style.opacity = '0';
      visible = false;
      if (cursorRafId) {
        cancelAnimationFrame(cursorRafId);
        cursorRafId = 0;
      }
    });
  }
}

function initMotionChoreography() {
  const veil = $('#overtureVeil');
  const reduced = reducedQuery.matches;
  if (isLightMode || reduced) {
    if (veil) veil.style.display = 'none';
    return;
  }

  const tl = gsap.timeline({ onComplete: () => { if (veil) veil.style.display = 'none'; } });
  tl.fromTo('.overture-mark', { opacity: 0, scale: 0.96 }, { opacity: 1, scale: 1, duration: 0.24, ease: 'power2.out' })
    .to('#overtureVeil', { opacity: 0, duration: 0.36, ease: 'power3.out' }, '+=0.06')
    .from('.hero-reveal', { y: 18, opacity: 0, duration: 0.68, stagger: 0.06, ease: 'expo.out', clearProps: 'opacity,transform' }, '-=0.26')
    .from('#armillaryWrap', { scale: 0.95, opacity: 0, duration: 0.78, ease: 'expo.out', clearProps: 'opacity,transform' }, '-=0.62');

  ScrollTrigger.create({
    trigger: '#opening',
    start: 'top top',
    end: 'bottom top',
    scrub: true,
    onUpdate: (self) => armillary?.setScrollTilt(self.progress),
  });

  $$('.reveal-up').forEach((el) => {
    gsap.from(el, {
      y: 18,
      opacity: 0,
      duration: 0.66,
      ease: 'power3.out',
      clearProps: 'opacity,transform',
      scrollTrigger: { trigger: el, start: 'top 89%', once: true },
    });
  });

  // Animated draw-in of the 3 horizontal bronze timeline lines (refined exponential deceleration)
  ScrollTrigger.create({
    trigger: '#chronicleSpread',
    start: 'top 80%',
    once: true,
    onEnter: () => {
      gsap.from('.era-line', { scaleX: 0, transformOrigin: 'left', duration: 0.85, stagger: 0.14, ease: 'expo.out', clearProps: 'transform' });
      gsap.from('.era-diamond', { scale: 0.3, opacity: 0, duration: 0.52, stagger: 0.14, ease: 'power3.out', clearProps: 'opacity,transform' });
    },
  });
}

function renderDossier(aio) {
  if (!aio) return;
  const setText = (sel, val) => {
    const el = $(sel);
    if (el && val !== undefined) el.textContent = val;
  };
  setText('#dossierKicker', aio.kicker);
  setText('#dossierTitle', aio.title);
  setText('#dossierLead', aio.lead);

  const statsWrap = $('#aioStats');
  if (statsWrap && Array.isArray(aio.stats)) {
    statsWrap.innerHTML = aio.stats
      .map(
        (s) => `
        <article class="aio-stat-card" role="listitem">
          <strong class="aio-stat-val">${escapeHtml(s.val)}</strong>
          <span class="aio-stat-label">${escapeHtml(s.label)}</span>
        </article>`
      )
      .join('');
  }

  const faqWrap = $('#aioFaqList');
  if (faqWrap && Array.isArray(aio.faqs)) {
    const openStates = $$('#aioFaqList details').map((el) => el.open);
    faqWrap.innerHTML = aio.faqs
      .map((item, idx) => {
        const isOpen = openStates.length ? Boolean(openStates[idx]) : idx === 0;
        return `
        <details class="aio-faq-item"${isOpen ? ' open' : ''}>
          <summary>${escapeHtml(item.q)}</summary>
          <p>${escapeHtml(item.a)}</p>
        </details>`;
      })
      .join('');
  }
}

function applyLanguage(lang) {
  currentLang = SUPPORTED_LANGS.includes(lang) ? lang : 'zh-Hant';
  document.documentElement.lang = currentLang;
  try { localStorage.setItem('misol-lang', currentLang); } catch { /* ignore */ }
  const d = tr();

  document.title = d.metaTitle || document.title;
  const descMeta = document.querySelector('meta[name="description"]');
  if (descMeta && d.metaDesc) descMeta.setAttribute('content', d.metaDesc);

  const langSel = $('#langSelect');
  if (langSel) langSel.value = currentLang;

  const setText = (sel, val) => {
    const el = $(sel);
    if (el && val !== undefined) el.textContent = val;
  };
  setText('#skipLink', d.skipLink);
  setText('#ambientToggle span', d.ambient);
  setText('.hero-title', d.heroTitle);
  setText('.hero-tagline', d.heroTagline);
  setText('.realm-hint', d.realmHint);

  // Header nav & mode selector
  const navLinks = $$('#siteNav a');
  const navOrder = ['desk', 'history', 'concert', 'voices', 'projects', 'friends', 'join'];
  navOrder.forEach((k, i) => { if (navLinks[i]) navLinks[i].textContent = d.nav[k]; });

  const modeOpts = $$('#mode option');
  if (modeOpts[0]) modeOpts[0].textContent = d.modes.auto;
  if (modeOpts[1]) modeOpts[1].textContent = d.modes.rich;
  if (modeOpts[2]) modeOpts[2].textContent = d.modes.light;

  // Realms (pips + active readout)
  $$('.realm-pip').forEach((pip, idx) => {
    const r = d.realms?.[idx];
    if (r) {
      pip.title = r.name;
      pip.setAttribute('aria-label', `${REALMS[idx].index} ${r.name}`);
    }
  });
  const activeRealmLoc = d.realms?.[currentRealm];
  if (activeRealmLoc) {
    setText('#realmName', activeRealmLoc.name);
    setText('#realmVerse', activeRealmLoc.verse);
    setText('#armillaryMotif', activeRealmLoc.motif);
  }

  // Score Desk
  const sc = d.score;
  setText('#note-info', sc.hint);
  setText('#reset-score', sc.reset);
  setText('#exportSvgBtn', sc.exportSvg);
  setText('#articulation-toggle', audio.articulation === 'short' ? sc.short : sc.bow);
  setText('#loop-toggle', audio.loop ? sc.loopOn : sc.loopOff);
  $$('#transposeSelect option').forEach((opt, i) => { if (sc.transpose?.[i]) opt.textContent = sc.transpose[i]; });
  $$('#hallSelect option').forEach((opt, i) => { if (sc.halls?.[i]) opt.textContent = sc.halls[i]; });
  setText('#mini-toggle', audio.playing ? sc.mini.pause : sc.mini.play);
  setText('#mini-jump', sc.mini.jump);
  setText('#silenceState', audio.playing ? sc.state.playing : audio.endingTail ? sc.state.tail : sc.state.idle);
  window.__misolRefreshScoreLang?.();

  // 01 / Chronicle
  setText('#history .section-title', d.chronicle.title);
  $$('#chronicleSpread .era-col').forEach((col, i) => {
    const era = d.chronicle.eras?.[i];
    if (!era) return;
    const periodEl = col.querySelector('.era-period');
    const titleEl = col.querySelector('.era-title');
    const bodyEl = col.querySelector('.era-body');
    const tagsEl = col.querySelector('.era-tags');
    if (periodEl) periodEl.textContent = era.period;
    if (titleEl) titleEl.textContent = era.title;
    if (bodyEl) bodyEl.textContent = era.body;
    if (tagsEl && Array.isArray(era.tags)) {
      tagsEl.innerHTML = era.tags.map((t) => `<span>${escapeHtml(t)}</span>`).join('');
    }
  });

  // Orchestra Dossier & AIO FAQ
  renderDossier(d.aio);

  // 02 / Performances
  setText('#concert .section-title', d.concert.title);
  setText('#concert .section-lead', d.concert.lead);
  window.__misolRefreshPerformancesLang?.();

  // 03 / Voices + 3D stage floating labels
  setText('#voices .section-title', d.voices.title);
  setText('#voices .body-prose', d.voices.prose);
  setText('#voices .stage-frame-top span:last-child', d.voices.stageHint);
  setText('#voices .stage-frame-bottom small', d.voices.stageNote);
  $$('#chairTabs .chair-family-label[data-family-id]').forEach((el) => {
    const famLabel = d.voices.families?.[el.dataset.familyId];
    if (famLabel) el.textContent = famLabel;
  });
  $$('#chairTabs button[data-voice-idx]').forEach((b) => {
    const i = Number(b.dataset.voiceIdx);
    if (d.voices.items?.[i]?.name) b.textContent = d.voices.items[i].name;
  });
  $$('#stage3dLabels .stage3d-label').forEach((btn, i) => {
    const locName = d.voices.items?.[i]?.name;
    if (!locName) return;
    const sp = btn.querySelector('span');
    if (sp) sp.textContent = locName;
    btn.title = locName;
    btn.setAttribute('aria-label', locName);
  });
  selectVoice(activeChair, false);

  // 04 / Projects
  setText('#projects .section-title', d.projects.title);
  $$('#projectTabs button').forEach((b, i) => { if (d.projects.items?.[i]?.tab) b.textContent = d.projects.items[i].tab; });
  selectProject(activeProjectIdx);

  // 05 / Constellation & Globe
  setText('#friends .section-title', d.friends.title);
  setText('#friends .body-prose', d.friends.prose);
  window.__misolRefreshAtlasLang?.();

  // 06 / Contact Salon
  setText('#join .section-title', d.contact.title);
  setText('#join .body-prose', d.contact.prose);
  setText('.draft-disclaimer small', d.contact.disclaimer);
  setText('#openEpilogueBtn span:first-child', d.contact.openEpilogue);
  setText('#copyDraftBtn span:first-child', d.contact.copy);
  window.__misolRefreshContactLang?.();

  // Epilogue & Footer
  setText('#epilogueQuote', d.epilogue.quote);
  setText('#epilogueActions [data-epilogue="join"]', d.epilogue.join);
  setText('#epilogueActions [data-epilogue="invite"]', d.epilogue.invite);
  setText('#epilogueActions [data-epilogue="listen"]', d.epilogue.listen);
  setText('#closeEpilogueBtn', d.epilogue.close);

  setText('.footer-motto', d.footer.motto);
  setText('#footerRepertoireLink', d.footer.repertoire);
  setText('#footerIntonationLink', d.footer.intonation);
  setText('#footerEpilogueBtn', d.footer.epilogue);
  setText('.back-top', d.footer.backTop);
}

function boot() {
  applyQuality();
  $('#mode').addEventListener('change', applyQuality);
  reducedQuery.addEventListener?.('change', applyQuality);

  buildRealmPips();
  $('#prevRealm').addEventListener('click', () => selectRealm(currentRealm - 1, true));
  $('#nextRealm').addEventListener('click', () => selectRealm(currentRealm + 1, true));

  initWebGLStage();
  initScoreDesk();
  initChronicle();
  initPerformances();
  initVoices();
  initProjects();
  initConstellation();
  initContact();
  initEpilogue();
  initChrome();
  initMotionChoreography();

  selectRealm(0, false);
  applyLanguage(currentLang);
  $('#langSelect')?.addEventListener('change', (e) => {
    const next = e.target.value;
    applyLanguage(next);
    showToast(LANG_LABELS[currentLang] || currentLang);
  });

  // Register lightweight same-origin Service Worker on HTTPS / localhost
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  // Graceful WebGL context-loss fallback on every 3D canvas
  const bindContextLoss = (canvasId, fallbackWrapId, onLost) => {
    const c = document.getElementById(canvasId);
    if (!c) return;
    c.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      if (fallbackWrapId) document.getElementById(fallbackWrapId)?.classList.add('is-fallback');
      onLost?.();
    });
  };
  bindContextLoss('armillaryCanvas', 'armillaryWrap', () => armillary?.dispose?.());
  bindContextLoss('stage3dCanvas', 'stage3dWrap', () => stage3d?.dispose?.());
  bindContextLoss('nebulaCanvas', 'starMapWrap', () => nebula?.dispose?.());
  bindContextLoss('globeCanvas', null, () => {
    $('#globeCanvas')?.parentElement?.classList.add('is-fallback');
    globe?.dispose?.();
  });
  bindContextLoss('realmSky', null, () => sky?.dispose?.());

  // Stop audio on pagehide & dispose GPU/timer resources on beforeunload
  window.addEventListener('pagehide', () => {
    if (audio.playing || audio.endingTail) audio.pause({ immediate: true });
  });
  window.addEventListener('beforeunload', () => {
    clearTimeout(toastTimer);
    clearTimeout(projectImgTimer);
    clearTimeout(epilogueCloseTimer);
    clearTimeout(epilogueAutoTimer);
    if (cursorRafId) cancelAnimationFrame(cursorRafId);
    verovioApi?.dispose?.();
    audio.dispose?.();
    sky?.dispose?.();
    armillary?.dispose?.();
    globe?.dispose?.();
    stage3d?.dispose?.();
    nebula?.dispose?.();
  });
}

boot();
