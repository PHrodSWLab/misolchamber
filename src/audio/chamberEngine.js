import { CacheStorage, Reverb, Sampler, SampleLoader, Soundfont, Versilian } from 'smplr';
import * as Tone from 'tone';
import { PRELUDE_SCORE } from '../data/misolData.js';
import vscoManifest from '../data/vscoManifest.json';

const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const INTERVAL_NAMES = {
  'zh-Hant': { 0: '完全一度 / 八度', 1: '小二度', 2: '大二度', 3: '小三度', 4: '大三度', 5: '完全四度', 6: '增四度 / 減五度', 7: '完全五度', 8: '小六度', 9: '大六度', 10: '小七度', 11: '大七度' },
  'zh-Hans': { 0: '纯一度 / 八度', 1: '小二度', 2: '大二度', 3: '小三度', 4: '大三度', 5: '纯四度', 6: '增四度 / 减五度', 7: '纯五度', 8: '小六度', 9: '大六度', 10: '小七度', 11: '大七度' },
  ja: { 0: '完全1度 / オクターブ', 1: '短2度', 2: '長2度', 3: '短3度', 4: '長3度', 5: '完全4度', 6: '増4度 / 減5度', 7: '完全5度', 8: '短6度', 9: '長6度', 10: '短7度', 11: '長7度' },
  ko: { 0: '완전1도 / 옥타브', 1: '단2도', 2: '장2도', 3: '단3도', 4: '장3도', 5: '완전4도', 6: '증4도 / 감5도', 7: '완전5도', 8: '단6도', 9: '장6도', 10: '단7도', 11: '장7도' },
  en: { 0: 'Unison / Octave', 1: 'Minor 2nd', 2: 'Major 2nd', 3: 'Minor 3rd', 4: 'Major 3rd', 5: 'Perfect 4th', 6: 'Tritone', 7: 'Perfect 5th', 8: 'Minor 6th', 9: 'Major 6th', 10: 'Minor 7th', 11: 'Major 7th' },
  fr: { 0: 'Unisson / Octave', 1: 'Seconde mineure', 2: 'Seconde majeure', 3: 'Tierce mineure', 4: 'Tierce majeure', 5: 'Quarte juste', 6: 'Triton', 7: 'Quinte juste', 8: 'Sixte mineure', 9: 'Sixte majeure', 10: 'Septième mineure', 11: 'Septième majeure' },
};

export function midiToName(midi) {
  return `${NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

export function describeInterval(midi, bassMidi, lang = 'zh-Hant') {
  const semi = Math.abs(midi - bassMidi);
  const table = INTERVAL_NAMES[lang] || INTERVAL_NAMES['zh-Hant'];
  const name = table[semi % 12] || table[0];
  if (semi < 12) return name;
  const octs = Math.floor(semi / 12);
  if (lang === 'en') return `${name} (+${octs} oct)`;
  if (lang === 'fr') return `${name} (+${octs} oct.)`;
  if (lang === 'ja') return `${name}（+${octs}オクターブ）`;
  if (lang === 'ko') return `${name} (+${octs}옥타브)`;
  if (lang === 'zh-Hans') return `${name}（跨 ${octs} 八度）`;
  return `${name}（跨 ${octs} 八度）`;
}

const LOCAL_VSCO_BASE = './audio/vsco';
const REMOTE_VSCO_BASE = 'https://raw.githubusercontent.com/sgossner/VSCO-2-CE/master';
const LOOKAHEAD_SEC = 0.14;
const SCHEDULER_INTERVAL_MS = 25;
const CACHE_NAME = 'misol-vsco-p0-v2';

// Dynamic velocity curve: Bar 1-3 & 7-8 select soft VSCO 'p' layer (<=66); Bar 4-6 select warm 'f' layer (>=67)
const BAR_MIDI_VELOCITY = [54, 60, 65, 80, 96, 78, 62, 52];

function buildLocalPreset(partId, art, fmt = null) {
  const items = vscoManifest.samples.filter((s) => s.part === partId && s.art === art);
  const map = {};
  const regions = items.map((s) => {
    map[s.id] = s.id;
    return {
      sample: s.id,
      keyRange: s.keyRange,
      pitch: s.pitch,
      velRange: s.velRange,
      volume: s.volume,
    };
  });
  const isShort = art === 'short';
  // Use ampVelDb: 18 + soft curve so p/f layers swell smoothly without a 22 dB volume cliff;
  // use retrigger: 'layer' because ChamberEngine explicitly manages durations & stops.
  const defaults = isShort
    ? { ampAttack: 0.004, ampRelease: 0.5, ampVelDb: 18, ampVelCurve: 'soft', retrigger: 'layer', lpfCutoffHz: 11000 }
    : {
        ampAttack: partId === 'flute' ? 0.028 : partId === 'violin' ? 0.045 : 0.055,
        ampRelease: partId === 'flute' ? 0.42 : 0.52,
        ampVelDb: 18,
        ampVelCurve: 'soft',
        retrigger: 'layer',
        lpfCutoffHz: partId === 'cello' ? 5600 : partId === 'viola' ? 7200 : 9800,
      };
  return {
    meta: { name: `VSCO 2 CE ${partId} (${art})`, license: 'CC0' },
    samples: {
      baseUrl: LOCAL_VSCO_BASE,
      formats: fmt ? [fmt] : ['ogg', 'm4a'],
      map,
    },
    defaults,
    groups: [{ label: `${partId}-${art}`, regions }],
  };
}

function buildRemoteWavPreset(partId) {
  const items = vscoManifest.samples.filter(
    (s) => s.part === partId && s.art === 'sus' && s.velRange[1] >= 127
  );
  const keepIds = new Set([
    'fl_sus_a4', 'fl_sus_c5_f', 'fl_sus_e5_f',
    'vn_sus_c4_f', 'vn_sus_e4_f', 'vn_sus_g4_f', 'vn_sus_a4_f',
    'va_sus_e3_f', 'va_sus_g3_f', 'va_sus_b3_f',
    'vc_sus_b2_f', 'vc_sus_d3_f', 'vc_sus_f3_f',
  ]);
  const chosen = items.filter((s) => keepIds.has(s.id));
  const map = {};
  const regions = chosen.map((s) => {
    map[s.id] = s.wavRel.replace(/\.wav$/i, '').split('/').map(encodeURIComponent).join('/');
    return {
      sample: s.id,
      keyRange: s.keyRange,
      pitch: s.pitch,
      volume: s.id.startsWith('fl_') ? 9 : s.id.startsWith('vn_') ? 1 : s.id.startsWith('va_') ? -1.5 : -4,
    };
  });
  return {
    meta: { name: `VSCO 2 CE ${partId} (remote WAV)`, license: 'CC0' },
    samples: { baseUrl: REMOTE_VSCO_BASE, formats: ['wav'], map },
    defaults: { ampAttack: 0.05, ampRelease: 0.52, ampVelDb: 18, ampVelCurve: 'soft', retrigger: 'layer', lpfCutoffHz: 8500 },
    groups: [{ label: `${partId}-wav`, regions }],
  };
}

const MUSYNG_NEEDED_NOTES = {
  flute: ['A4', 'B4', 'C5', 'D5', 'E5', 'F5', 'G5'],
  violin: ['C#4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4'],
  viola: ['F3', 'G3', 'A3', 'B3', 'C4', 'D4', 'E4'],
  cello: ['A2', 'D3', 'E3', 'F3', 'G3', 'A3'],
};

const HALL_PRESETS = {
  chamber: {
    dur: 1.45, decayIr: 3.3, lpfAlpha: 0.72,
    wet: 0.24, dry: 0.90,
    dattorro: { bandwidth: 0.80, inputDiffusion1: 0.72, inputDiffusion2: 0.60, decay: 0.40, decayDiffusion1: 0.68, decayDiffusion2: 0.50, damping: 0.34, excursionRate: 0.45, excursionDepth: 0.50 },
  },
  hall: {
    dur: 2.65, decayIr: 2.6, lpfAlpha: 0.80,
    wet: 0.35, dry: 0.84,
    dattorro: { bandwidth: 0.72, inputDiffusion1: 0.75, inputDiffusion2: 0.625, decay: 0.60, decayDiffusion1: 0.72, decayDiffusion2: 0.55, damping: 0.42, excursionRate: 0.55, excursionDepth: 0.80 },
  },
  cathedral: {
    dur: 4.0, decayIr: 1.95, lpfAlpha: 0.86,
    wet: 0.48, dry: 0.74,
    dattorro: { bandwidth: 0.64, inputDiffusion1: 0.78, inputDiffusion2: 0.65, decay: 0.76, decayDiffusion1: 0.76, decayDiffusion2: 0.58, damping: 0.48, excursionRate: 0.62, excursionDepth: 1.0 },
  },
};

function createCachingStorage({ timeoutMs = 20000, okUrls = null, useCache = true } = {}) {
  const canUseCache =
    useCache && typeof window !== 'undefined' && 'caches' in window && window.isSecureContext;
  const smplrCache = canUseCache ? CacheStorage(CACHE_NAME) : null;
  let cacheHits = 0;

  return {
    get cacheHits() {
      return cacheHits;
    },
    async fetch(url) {
      if (smplrCache && !url.startsWith('blob:')) {
        try {
          const cache = await caches.open(CACHE_NAME);
          const hit = await cache.match(url);
          if (hit && hit.ok) {
            cacheHits += 1;
            if (okUrls) okUrls.add(url);
            return {
              status: hit.status,
              arrayBuffer: () => hit.arrayBuffer(),
              json: () => hit.json(),
              text: () => hit.text(),
            };
          }
        } catch {
          // Proceed to network fetch
        }
      }

      const ctrl = new AbortController();
      const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const res = await fetch(url, { signal: ctrl.signal, mode: 'cors', credentials: 'omit' });
        if (res.ok) {
          if (okUrls) okUrls.add(url);
          if (smplrCache && res.type !== 'opaque') {
            try {
              const cache = await caches.open(CACHE_NAME);
              await cache.put(url, res.clone());
            } catch {
              // Ignore quota errors
            }
          }
        }
        return {
          status: res.status,
          arrayBuffer: () => res.arrayBuffer(),
          json: () => res.json(),
          text: () => res.text(),
        };
      } finally {
        window.clearTimeout(timer);
      }
    },
  };
}

/**
 * Chamber Orchestra Engine (Deep-Repaired Playback & Sync):
 * - Single native AudioContext shared between Tone.js and smplr (DattorroReverb compatible)
 * - Trimmed, evenly RMS-balanced v2 VSCO 2 CE Opus/M4A (56 samples, 2.56 MB) + CacheStorage v2
 * - Awaits initial sample load (capped at 3.5s) on first Play so Bar 1 never jumps from synth -> VSCO mid-phrase
 * - Separate scheduleOriginTime & displayOriginTime eliminate negative-beat wraparound glitches
 * - Clean Bar 8 completion: never cancels last-note visual bursts early before beat 32 arrives
 * - Fixed Dattorro preDelay eliminates metallic zipper artifacts when switching halls live
 */
export class ChamberEngine {
  constructor() {
    this.ctx = null;
    this.initialized = false;
    this.loadingSamples = false;
    this.loadPromise = null;
    this.engineMode = 'standby';
    this.reverbMode = 'init';
    this.sourceMode = 'none';
    this.cacheEnabled = typeof window !== 'undefined' && 'caches' in window && window.isSecureContext;
    this.cacheHits = 0;
    this.partBanks = {};
    this.versilianGlassLoaded = false;

    this.playing = false;
    this.endingTail = false;
    this.loop = false;
    this.articulation = 'sus';
    this.score = PRELUDE_SCORE;
    this.transposeSemis = 0;
    this.bpm = this.score.bpmDefault;
    this.tuningA = 442;
    this.hallMode = 'hall';
    this.volume = 0.78;
    this.ambientEnabled = false;
    this.mutedParts = new Set();

    this.currentBeat = 0;
    this.displayOriginTime = 0;
    this.scheduleOriginTime = 0;
    this.schedulerInterval = 0;
    this.loopGen = 0;
    this.triggered = new Set();
    this.dynamicLevel = 0.25;
    this.silenceFactor = 1.0;
    this.targetSilence = 1.0;
    this.tailAlpha = 0;
    this.energy = 0;
    this.voiceLevels = [0, 0, 0, 0];

    this.susSamplers = {};
    this.shortSamplers = {};
    this.glassSampler = null;
    this.partGains = {};
    this.partPans = {};
    this.previewCounts = { flute: 0, violin: 0, viola: 0, cello: 0 };
    this.toneSynths = null;
    this.toneGlass = null;
    this.toneFilter = null;

    this.silenceBus = null;
    this.dryGain = null;
    this.dattorro = null;
    this.dattorroWetGain = null;
    this.reverbBuses = {};
    this.masterGain = null;
    this.glueComp = null;
    this.safetyLimiter = null;
    this.analyser = null;
    this.timeData = null;
    this.freqData = null;
    this.floatTimeData = null;

    this.tailTimer = 0;
    this.activeHandles = new Set();
    this.scheduledTimers = new Set();
    this.visualTimers = new Set();
    this.chordTimers = new Set();
    this.finaleTimers = new Set();
    this.maxPeakSeen = 0;
    this.lastPeakDb = -100;
    this.lastRmsDb = -100;
    this.initPromise = null;
    this.disposed = false;

    this.onStatusChange = null;
    this.onNoteFired = null;
    this.onStateChange = null;
  }

  getDetuneCents() {
    return this.tuningA === 442 ? 1200 * Math.log2(442 / 440) : 0;
  }

  beatToSec(beat) {
    return beat * (60 / this.bpm);
  }

  secToBeat(sec) {
    return sec * (this.bpm / 60);
  }

  getActiveSampler(partId) {
    if (this.articulation === 'short' && this.shortSamplers[partId]) {
      return this.shortSamplers[partId];
    }
    return this.susSamplers[partId] || null;
  }

  trackTimer(fn, delayMs, bucket = this.scheduledTimers) {
    const id = window.setTimeout(() => {
      bucket.delete(id);
      if (!this.disposed) fn();
    }, Math.max(0, delayMs));
    bucket.add(id);
    return id;
  }

  clearTimerBucket(bucket) {
    bucket.forEach((id) => window.clearTimeout(id));
    bucket.clear();
  }

  createImpulseBuffer(ctx, duration, decay, lpfAlpha = 0.8) {
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * duration);
    const buf = ctx.createBuffer(2, len, rate);
    let energySum = 0;
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let prev = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.min(1, i / (rate * 0.012)) * Math.pow(1 - t, decay);
        const raw = (Math.random() * 2 - 1) * env;
        prev = prev * lpfAlpha + raw * (1 - lpfAlpha);
        data[i] = prev;
        energySum += prev * prev;
      }
    }
    const rms = Math.sqrt(energySum / Math.max(1, len * 2));
    const norm = rms > 1e-6 ? 0.065 / rms : 1;
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) data[i] *= norm;
    }
    return buf;
  }

  async ensureStarted() {
    if (this.disposed) return;
    if (this.initialized) {
      if (this.ctx && this.ctx.state !== 'running') await this.ctx.resume();
      return;
    }
    if (this.initPromise) {
      await this.initPromise;
      return;
    }
    this.initPromise = this._doInit();
    try {
      await this.initPromise;
    } finally {
      this.initPromise = null;
    }
  }

  async _doInit() {
    const existing = Tone.getContext()?.rawContext;
    const NativeAudioCtx = window.AudioContext || window.webkitAudioContext;
    const BaseCtx = window.BaseAudioContext;
    if (NativeAudioCtx && BaseCtx && !(existing instanceof BaseCtx)) {
      Tone.setContext(new NativeAudioCtx(), true);
    }
    await Tone.start();
    const rawCtx = Tone.getContext().rawContext;
    if (rawCtx.state !== 'running') await rawCtx.resume();
    this.ctx = rawCtx;

    this.silenceBus = rawCtx.createGain();
    this.silenceBus.gain.value = 1;

    this.dryGain = rawCtx.createGain();
    this.dryGain.gain.value = HALL_PRESETS[this.hallMode].dry;

    this.masterGain = rawCtx.createGain();
    this.masterGain.gain.value = this.volume;

    this.glueComp = rawCtx.createDynamicsCompressor();
    this.glueComp.threshold.value = -14;
    this.glueComp.knee.value = 18;
    this.glueComp.ratio.value = 4;
    this.glueComp.attack.value = 0.012;
    this.glueComp.release.value = 0.18;

    this.safetyLimiter = rawCtx.createDynamicsCompressor();
    this.safetyLimiter.threshold.value = -2;
    this.safetyLimiter.knee.value = 0;
    this.safetyLimiter.ratio.value = 20;
    this.safetyLimiter.attack.value = 0.002;
    this.safetyLimiter.release.value = 0.08;

    this.analyser = rawCtx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.8;
    this.timeData = new Uint8Array(this.analyser.frequencyBinCount);
    this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
    this.floatTimeData = new Float32Array(this.analyser.fftSize);

    this.silenceBus.connect(this.dryGain);
    this.dryGain.connect(this.masterGain);

    let dattorroOk = false;
    try {
      const wetBus = rawCtx.createGain();
      wetBus.gain.value = HALL_PRESETS[this.hallMode].wet;
      wetBus.connect(this.masterGain);
      const rev = Reverb(rawCtx);
      rev.connect(wetBus);
      await rev.ready();
      if (rev.isReady) {
        this.dattorro = rev;
        this.dattorroWetGain = wetBus;
        this.silenceBus.connect(rev.input);
        const now = rawCtx.currentTime;
        rev.getParam('dry')?.setValueAtTime(0, now);
        rev.getParam('wet')?.setValueAtTime(1, now);
        // Fixed 22ms acoustic pre-delay prevents metallic zipper sweep during live hall switching
        rev.getParam('preDelay')?.setValueAtTime(Math.round(rawCtx.sampleRate * 0.022), now);
        this.reverbMode = 'dattorro';
        dattorroOk = true;
      } else {
        wetBus.disconnect();
      }
    } catch (err) {
      console.warn('DattorroReverb fallback to ConvolverNode:', err);
    }

    if (!dattorroOk) {
      Object.entries(HALL_PRESETS).forEach(([mode, cfg]) => {
        const convolver = rawCtx.createConvolver();
        convolver.buffer = this.createImpulseBuffer(rawCtx, cfg.dur, cfg.decayIr, cfg.lpfAlpha);
        const gain = rawCtx.createGain();
        gain.gain.value = mode === this.hallMode ? cfg.wet : 0;
        this.silenceBus.connect(convolver);
        convolver.connect(gain);
        gain.connect(this.masterGain);
        this.reverbBuses[mode] = { convolver, gain };
      });
      this.reverbMode = 'convolver';
    }

    this.masterGain.connect(this.glueComp);
    this.glueComp.connect(this.safetyLimiter);
    this.safetyLimiter.connect(this.analyser);
    this.analyser.connect(rawCtx.destination);

    const panMap = { flute: -0.05, violin: -0.58, viola: 0.14, cello: 0.56 };
    this.score.partMeta.forEach((p) => {
      const g = rawCtx.createGain();
      g.gain.value = this.mutedParts.has(p.id) ? 0 : 1;
      const pan = rawCtx.createStereoPanner();
      pan.pan.value = panMap[p.id] || 0;
      g.connect(pan);
      pan.connect(this.silenceBus);
      this.partGains[p.id] = g;
      this.partPans[p.id] = pan;
    });

    this.applyHallMode(this.hallMode);
    this.initialized = true;

    this.initToneFallback();
    this.loadPromise = this.loadRealSamples();
  }

  initToneFallback() {
    try {
      this.toneGlass = new Tone.PolySynth(Tone.FMSynth, {
        maxPolyphony: 8,
        harmonicity: 3.01,
        modulationIndex: 1.4,
        oscillator: { type: 'sine' },
        envelope: { attack: 0.04, decay: 1.6, sustain: 0.06, release: 2.6 },
        volume: -14,
      });
      this.toneGlass.connect(this.silenceBus);

      this.toneFilter = this.ctx.createBiquadFilter();
      this.toneFilter.type = 'lowpass';
      this.toneFilter.frequency.value = 2600;
      this.toneFilter.Q.value = 0.7;

      const makeVoice = (opts) => new Tone.PolySynth(Tone.Synth, { maxPolyphony: 4, ...opts });
      this.toneSynths = {
        flute: makeVoice({ oscillator: { type: 'sine' }, envelope: { attack: 0.09, decay: 0.2, sustain: 0.65, release: 0.55 }, volume: -12 }),
        violin: makeVoice({ oscillator: { type: 'triangle' }, envelope: { attack: 0.12, decay: 0.25, sustain: 0.68, release: 0.6 }, volume: -14 }),
        viola: makeVoice({ oscillator: { type: 'triangle' }, envelope: { attack: 0.14, decay: 0.28, sustain: 0.62, release: 0.65 }, volume: -14 }),
        cello: makeVoice({ oscillator: { type: 'sawtooth' }, envelope: { attack: 0.16, decay: 0.32, sustain: 0.68, release: 0.75 }, volume: -20 }),
      };
      this.toneSynths.flute.connect(this.partGains.flute);
      this.toneSynths.violin.connect(this.partGains.violin);
      this.toneSynths.viola.connect(this.partGains.viola);
      this.toneSynths.cello.connect(this.toneFilter);
      this.toneFilter.connect(this.partGains.cello);
    } catch (err) {
      console.warn('Tone fallback init warning:', err);
    }
  }

  updateBadge() {
    const vscoCount = Object.values(this.partBanks).filter((b) => b.startsWith('vsco')).length;
    const musyngCount = Object.values(this.partBanks).filter((b) => b === 'musyng').length;
    const glassTag = this.versilianGlassLoaded ? 'Versilian 琉璃杯 + ' : '';
    const revTag = this.reverbMode === 'dattorro' ? 'Dattorro' : 'Hall IR';
    const cacheTag = this.cacheHits > 0 ? ' · 快取' : '';

    if (vscoCount === 4) {
      this.engineMode = 'vsco';
      const fmtTag = this.sourceMode === 'local-opus' ? 'Opus 雙動態' : this.sourceMode === 'local-m4a' ? 'M4A 雙動態' : 'WAV';
      this.onStatusChange?.(`smplr · ${glassTag}VSCO 2 CE (${fmtTag}${cacheTag}) · ${revTag}`);
    } else if (vscoCount + musyngCount === 4) {
      this.engineMode = vscoCount > 0 ? 'vsco' : 'musyng';
      const label = vscoCount > 0 ? `VSCO 2 CE (${vscoCount}/4) + MusyngKite` : 'MusyngKite 備援取樣';
      this.onStatusChange?.(`smplr · ${glassTag}${label} · ${revTag}`);
    } else if (this.loadingSamples) {
      this.onStatusChange?.(`smplr · 載入 VSCO 2 CE 中…`);
    } else {
      this.engineMode = 'fallback';
      this.onStatusChange?.('Tone.js 暖聲備援合成（離線）');
    }
  }

  detectLocalFormat() {
    if (typeof document === 'undefined') return 'm4a';
    const isSafari = /^((?!chrome|android).)*safari/i.test(navigator.userAgent);
    const audio = document.createElement('audio');
    if (!isSafari && audio.canPlayType('audio/ogg; codecs="opus"')) return 'ogg';
    return 'm4a';
  }

  async loadRealSamples() {
    if (this.loadingSamples || this.engineMode === 'vsco' || !this.ctx) return;
    this.loadingSamples = true;
    this.engineMode = 'loading';

    const totalLocal = vscoManifest.count;
    this.onStatusChange?.(`smplr · 載入 VSCO 2 CE Opus/M4A (0/${totalLocal})…`);

    const okUrls = new Set();
    const storage = createCachingStorage({ timeoutMs: 22000, okUrls, useCache: this.cacheEnabled });
    const sharedLoader = SampleLoader(this.ctx, { storage });
    const localFmt = this.detectLocalFormat();
    const isFileProtocol = typeof location !== 'undefined' && location.protocol === 'file:';

    let loadedCount = 0;
    const reportProgress = () => {
      loadedCount += 1;
      if (this.loadingSamples) {
        this.onStatusChange?.(`smplr · 載入 VSCO 2 CE (${Math.min(loadedCount, totalLocal)}/${totalLocal})…`);
      }
    };

    try {
      // Purge stale v1 CacheStorage silently if present
      if (this.cacheEnabled) {
        caches.delete('misol-vsco-p0-v1').catch(() => {});
      }

      const glassPromise = (async () => {
        const g = new Versilian(this.ctx, {
          instrument: 'Idiophones/Friction Idiophones/Wine Glasses - Slow',
          destination: this.silenceBus,
          volume: 74,
          storage,
        });
        await g.load;
        this.glassSampler = g;
        this.versilianGlassLoaded = true;
      })().catch((err) => {
        console.warn('Versilian Wine Glasses fallback:', err);
      });

      const partPromises = this.score.partMeta.map(async (p) => {
        if (!isFileProtocol) {
          try {
            const susPreset = buildLocalPreset(p.id, 'sus', localFmt);
            const shortPreset = buildLocalPreset(p.id, 'short', localFmt);
            const susUrls = Object.keys(susPreset.samples.map).map((id) => `${LOCAL_VSCO_BASE}/${id}.${localFmt}`);
            const shortUrls = Object.keys(shortPreset.samples.map).map((id) => `${LOCAL_VSCO_BASE}/${id}.${localFmt}`);

            const sus = new Sampler(this.ctx, {
              preset: susPreset,
              loader: sharedLoader,
              storage,
              destination: this.partGains[p.id],
              volume: 98,
              onLoadProgress: () => reportProgress(),
            });
            const short = new Sampler(this.ctx, {
              preset: shortPreset,
              loader: sharedLoader,
              storage,
              destination: this.partGains[p.id],
              volume: 98,
              onLoadProgress: () => reportProgress(),
            });
            await Promise.all([sus.load, short.load]);

            const susOk = susUrls.every((u) => okUrls.has(u));
            const shortOk = shortUrls.every((u) => okUrls.has(u));
            if (susOk) {
              this.susSamplers[p.id] = sus;
              if (shortOk) this.shortSamplers[p.id] = short;
              this.partBanks[p.id] = shortOk ? 'vsco-local-full' : 'vsco-local-sus';
              this.sourceMode = localFmt === 'ogg' ? 'local-opus' : 'local-m4a';
              return;
            }
            throw new Error(`Local VSCO incomplete for ${p.id}`);
          } catch (localErr) {
            console.warn(`Local VSCO ${p.id} fallback to remote WAV:`, localErr);
          }
        }

        try {
          const remotePreset = buildRemoteWavPreset(p.id);
          const expectedUrls = Object.values(remotePreset.samples.map).map(
            (rel) => `${REMOTE_VSCO_BASE}/${rel}.wav`
          );
          const remoteSampler = new Sampler(this.ctx, {
            preset: remotePreset,
            loader: sharedLoader,
            storage,
            destination: this.partGains[p.id],
            volume: 94,
          });
          await remoteSampler.load;
          if (expectedUrls.every((u) => okUrls.has(u))) {
            this.susSamplers[p.id] = remoteSampler;
            this.partBanks[p.id] = 'vsco-remote';
            if (!this.sourceMode || this.sourceMode === 'none') this.sourceMode = 'remote-wav';
            return;
          }
          throw new Error(`Remote VSCO incomplete for ${p.id}`);
        } catch (err) {
          console.warn(`VSCO remote ${p.id} fallback to MusyngKite:`, err);
          try {
            const sf = new Soundfont(this.ctx, {
              kit: 'MusyngKite',
              instrument: p.id,
              destination: this.partGains[p.id],
              volume: 78,
              extraGain: 0.75,
              notesToLoad: { notes: MUSYNG_NEEDED_NOTES[p.id], velocity: 80 },
            });
            await sf.load;
            this.susSamplers[p.id] = sf;
            this.partBanks[p.id] = 'musyng';
          } catch (err2) {
            console.warn(`MusyngKite ${p.id} fallback to Tone.js:`, err2);
            this.partBanks[p.id] = 'tone';
          }
        }
      });

      await Promise.all([...partPromises, glassPromise]);
      this.cacheHits = storage.cacheHits;
    } finally {
      this.loadingSamples = false;
      this.updateBadge();
    }
  }

  applyHallMode(mode) {
    if (!HALL_PRESETS[mode]) return;
    this.hallMode = mode;
    if (!this.ctx || !this.dryGain) return;
    const preset = HALL_PRESETS[mode];
    const now = this.ctx.currentTime;
    this.dryGain.gain.setTargetAtTime(preset.dry, now, 0.08);

    if (this.dattorro && this.dattorroWetGain) {
      this.dattorroWetGain.gain.setTargetAtTime(preset.wet, now, 0.14);
      const d = preset.dattorro;
      const setP = (name, val, tc = 0.2) => {
        const param = this.dattorro.getParam(name);
        if (param) param.setTargetAtTime(val, now, tc);
      };
      setP('bandwidth', d.bandwidth);
      setP('inputDiffusion1', d.inputDiffusion1);
      setP('inputDiffusion2', d.inputDiffusion2);
      setP('decay', d.decay);
      setP('decayDiffusion1', d.decayDiffusion1);
      setP('decayDiffusion2', d.decayDiffusion2);
      setP('damping', d.damping);
      setP('excursionRate', d.excursionRate);
      setP('excursionDepth', d.excursionDepth);
    } else {
      Object.entries(this.reverbBuses).forEach(([k, bus]) => {
        bus.gain.gain.setTargetAtTime(k === mode ? HALL_PRESETS[k].wet : 0, now, 0.12);
      });
    }
  }

  setArticulation(art) {
    const next = art === 'short' ? 'short' : 'sus';
    if (this.articulation === next) return;
    this.articulation = next;
    if (next === 'short') {
      this.score.partMeta.forEach((p) => {
        try { this.susSamplers[p.id]?.stop?.(); } catch { /* ignore */ }
      });
    }
  }

  setScore(scoreObj) {
    if (!scoreObj || scoreObj.id === this.score.id) return;
    if (this.playing || this.endingTail) this.pause({ immediate: true });
    this.score = scoreObj;
    this.currentBeat = 0;
    this.triggered.clear();
    this.endingTail = false;
    this.energy = 0;
    this.voiceLevels.fill(0);
  }

  setTranspose(semis) {
    const allowed = new Set([-2, 0, 2]);
    this.transposeSemis = allowed.has(Number(semis)) ? Number(semis) : 0;
  }

  setVolume(val) {
    this.volume = Math.max(0, Math.min(1, Number(val) || 0));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.04);
    }
  }

  setTuning(hz) {
    this.tuningA = hz === 440 ? 440 : 442;
  }

  setBpm(bpm) {
    const next = bpm === 76 ? 76 : 66;
    if (next === this.bpm) return;
    if (this.playing && this.ctx) {
      const nowBeat = Math.max(
        0,
        Math.min(this.score.totalBeats, this.secToBeat(this.ctx.currentTime - this.displayOriginTime))
      );
      this.currentBeat = nowBeat;
      this.bpm = next;
      const newOrigin = this.ctx.currentTime - this.beatToSec(nowBeat);
      this.displayOriginTime = newOrigin;
      this.scheduleOriginTime = newOrigin;
      this.stopAllVoices();
      this.triggered.clear();
      this.score.events.forEach((ev, idx) => {
        if (ev[3] < nowBeat) this.triggered.add(idx);
      });
      this.loopGen += 1;
      this.runLookahead();
    } else {
      this.bpm = next;
    }
  }

  setLoop(on) {
    this.loop = Boolean(on);
  }

  stopPartVoices(partId) {
    try { this.susSamplers[partId]?.stop?.(); } catch { /* ignore */ }
    try { this.shortSamplers[partId]?.stop?.(); } catch { /* ignore */ }
    try { this.toneSynths?.[partId]?.releaseAll?.(); } catch { /* ignore */ }
  }

  stopGlassVoices(stopId) {
    try {
      if (stopId) this.glassSampler?.stop?.({ stopId });
      else this.glassSampler?.stop?.();
    } catch { /* ignore */ }
    try { this.toneGlass?.releaseAll?.(); } catch { /* ignore */ }
  }

  stopAllVoices({ includeGlass = false } = {}) {
    this.clearTimerBucket(this.scheduledTimers);
    this.clearTimerBucket(this.visualTimers);
    if (includeGlass) {
      this.clearTimerBucket(this.chordTimers);
      this.clearTimerBucket(this.finaleTimers);
    }
    this.score.partMeta.forEach((p) => {
      this.previewCounts[p.id] = 0;
      this.stopPartVoices(p.id);
    });
    this.activeHandles.forEach((h) => {
      try { h.stop?.(); } catch { /* ignore */ }
    });
    this.activeHandles.clear();
    if (includeGlass) this.stopGlassVoices();
    this.applyMutes();
  }

  toggleMute(partId) {
    if (this.mutedParts.has(partId)) {
      this.mutedParts.delete(partId);
    } else {
      this.mutedParts.add(partId);
      this.previewCounts[partId] = 0;
      this.stopPartVoices(partId);
    }
    this.applyMutes();
  }

  soloPart(partId) {
    const onlyThis = this.mutedParts.size === 3 && !this.mutedParts.has(partId);
    this.mutedParts.clear();
    if (!onlyThis) {
      this.score.partMeta.forEach((p) => {
        if (p.id !== partId) {
          this.mutedParts.add(p.id);
          this.previewCounts[p.id] = 0;
          this.stopPartVoices(p.id);
        }
      });
    }
    this.applyMutes();
    return !onlyThis;
  }

  applyMutes() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.score.partMeta.forEach((p) => {
      const g = this.partGains[p.id];
      if (!g) return;
      const audible = !this.mutedParts.has(p.id) || this.previewCounts[p.id] > 0;
      g.gain.cancelScheduledValues(now);
      g.gain.setTargetAtTime(audible ? 1 : 0, now, audible ? 0.025 : 0.045);
    });
  }

  triggerVoice(partId, midi, durationSec, midiVelocity = 82, stopId = undefined, startTime = undefined) {
    if (!this.initialized || this.disposed) return;
    const detune = this.getDetuneCents();
    const isShort = this.articulation === 'short' && Boolean(this.shortSamplers[partId]);
    const safeDur = isShort
      ? Math.max(0.28, Math.min(1.6, durationSec))
      : Math.max(0.25, Math.min(5.6, durationSec));
    const velocity = Math.round(Math.max(36, Math.min(116, midiVelocity)));

    const sampler = this.getActiveSampler(partId);
    const playedMidi = Math.max(36, Math.min(88, midi + this.transposeSemis));
    if (sampler) {
      if (this.activeHandles.size > 32) {
        const oldest = this.activeHandles.values().next().value;
        try { oldest?.stop?.(); } catch { /* ignore */ }
        this.activeHandles.delete(oldest);
      }
      const event = {
        note: playedMidi,
        velocity,
        duration: safeDur,
        detune,
        stopId,
      };
      if (startTime !== undefined) event.time = startTime;
      const handle = sampler.start(event);
      if (handle) {
        this.activeHandles.add(handle);
        const waitMs = startTime !== undefined && this.ctx
          ? Math.max(0, (startTime - this.ctx.currentTime) * 1000) + (safeDur + 0.9) * 1000
          : (safeDur + 0.9) * 1000;
        this.trackTimer(() => this.activeHandles.delete(handle), waitMs);
      }
    } else if (this.toneSynths?.[partId]) {
      const freq = this.tuningA * Math.pow(2, (playedMidi - 69) / 12);
      const tNorm = Math.min(0.75, (velocity / 127) * 0.8);
      this.toneSynths[partId].triggerAttackRelease(freq, safeDur, startTime, tNorm);
    }
  }

  async previewNote(partId, midi, durSec = 1.55) {
    await this.ensureStarted();
    if (!this.ctx || !this.partGains[partId]) return;

    this.targetSilence = 1.0;
    const now = this.ctx.currentTime;
    if (this.silenceBus) {
      this.silenceBus.gain.cancelScheduledValues(now);
      this.silenceBus.gain.setTargetAtTime(1, now, 0.03);
    }

    const wasMuted = this.mutedParts.has(partId);
    if (wasMuted) {
      this.previewCounts[partId] = (this.previewCounts[partId] || 0) + 1;
      this.applyMutes();
    }

    if (!this.playing) this.stopPartVoices(partId);
    this.triggerVoice(partId, midi, durSec, 86, `preview-${partId}-${Date.now()}`);

    const pIdx = this.score.partMeta.findIndex((p) => p.id === partId);
    if (pIdx >= 0) this.voiceLevels[pIdx] = Math.min(1, Math.max(this.voiceLevels[pIdx], 0.82));

    if (wasMuted) {
      this.trackTimer(() => {
        this.previewCounts[partId] = Math.max(0, (this.previewCounts[partId] || 0) - 1);
        this.applyMutes();
      }, (durSec + 0.35) * 1000);
    }
  }

  async playRealmChord(notes) {
    if (!this.ambientEnabled) return;
    try {
      await this.ensureStarted();
      if (!this.ctx) return;
      this.clearTimerBucket(this.chordTimers);
      this.stopGlassVoices('realm');
      if (this.silenceBus) {
        const now = this.ctx.currentTime;
        this.silenceBus.gain.cancelScheduledValues(now);
        this.silenceBus.gain.setTargetAtTime(1, now, 0.05);
      }
      const detune = this.getDetuneCents();
      const baseTime = this.ctx.currentTime + 0.03;
      notes.slice(0, 4).forEach((note, i) => {
        const t = baseTime + i * 0.105;
        if (this.glassSampler) {
          this.glassSampler.start({ note, velocity: 50 - i * 4, duration: 2.3, time: t, detune, stopId: 'realm' });
        } else if (this.toneGlass) {
          this.toneGlass.triggerAttackRelease(note, 2.0, t, 0.28);
        }
      });
    } catch { /* ignore */ }
  }

  async playGlassHarpFinale() {
    try {
      await this.ensureStarted();
      if (!this.ctx) return false;
      this.clearTimerBucket(this.finaleTimers);
      this.stopGlassVoices('finale');
      if (this.silenceBus) {
        const now = this.ctx.currentTime;
        this.silenceBus.gain.cancelScheduledValues(now);
        this.silenceBus.gain.setTargetAtTime(1, now, 0.08);
      }
      this.targetSilence = 1.0;

      const notes = ['F5', 'C5', 'A4', 'G4', 'F4'];
      const offsets = [0.04, 0.66, 1.28, 1.96, 2.76];
      const detune = this.getDetuneCents();
      const baseTime = this.ctx.currentTime;
      notes.forEach((n, idx) => {
        const t = baseTime + offsets[idx];
        const dur = idx === notes.length - 1 ? 4.2 : 2.8;
        if (this.glassSampler) {
          this.glassSampler.start({ note: n, velocity: 74 - idx * 6, duration: dur, time: t, detune, stopId: 'finale' });
        } else if (this.toneGlass) {
          this.toneGlass.triggerAttackRelease(n, idx === notes.length - 1 ? 3.8 : 2.5, t, 0.44 - idx * 0.05);
        }
      });
      return true;
    } catch {
      return false;
    }
  }

  /* -------------------------------------------
     SAMPLE-ACCURATE AUDIO-CLOCK LOOKAHEAD SCHEDULER
  ------------------------------------------- */
  startScheduler() {
    this.stopSchedulerInterval();
    this.clearTimerBucket(this.visualTimers);
    if (!this.ctx) return;
    const origin = this.ctx.currentTime - this.beatToSec(this.currentBeat);
    this.displayOriginTime = origin;
    this.scheduleOriginTime = origin;
    this.loopGen += 1;
    this.runLookahead();
    this.schedulerInterval = window.setInterval(() => this.runLookahead(), SCHEDULER_INTERVAL_MS);
  }

  stopSchedulerInterval() {
    if (this.schedulerInterval) {
      window.clearInterval(this.schedulerInterval);
      this.schedulerInterval = 0;
    }
  }

  stopScheduler() {
    this.stopSchedulerInterval();
    this.clearTimerBucket(this.visualTimers);
  }

  runLookahead() {
    if (!this.playing || !this.ctx || this.disposed) return;
    const now = this.ctx.currentTime;
    const horizon = now + LOOKAHEAD_SEC;
    const gen = this.loopGen;
    const beatDurSec = 60 / this.bpm;
    const totalSec = this.beatToSec(this.score.totalBeats);

    while (this.playing && gen === this.loopGen) {
      let scheduledWrap = false;
      this.score.events.forEach((ev, idx) => {
        if (this.triggered.has(idx)) return;
        const [partId, pIdx, midi, startBeat, durBeats, bar] = ev;
        const eventAudioTime = this.scheduleOriginTime + startBeat * beatDurSec;
        if (eventAudioTime <= horizon) {
          this.triggered.add(idx);
          if (eventAudioTime >= now - 0.12) {
            const safeStart = Math.max(now + 0.008, eventAudioTime);
            const barVel = BAR_MIDI_VELOCITY[bar - 1] || 72;
            const partVel = partId === 'flute' ? barVel + 4 : barVel;
            if (!this.mutedParts.has(partId)) {
              this.triggerVoice(
                partId,
                midi,
                durBeats * beatDurSec * 0.98,
                partVel,
                `${partId}-${bar}-${idx}`,
                safeStart
              );
            }
            const delayMs = Math.max(0, (safeStart - now) * 1000);
            this.trackTimer(() => {
              if (!this.playing || gen !== this.loopGen) return;
              if (!this.mutedParts.has(partId)) {
                this.voiceLevels[pIdx] = Math.min(1, Math.max(this.voiceLevels[pIdx], partVel / 100));
              }
              this.onNoteFired?.(idx, ev);
            }, delayMs, this.visualTimers);
          }
        }
      });

      const endAudioTime = this.scheduleOriginTime + totalSec;
      if (horizon >= endAudioTime) {
        if (this.loop) {
          // Advance scheduleOriginTime for lookahead, but only advance displayOriginTime at the exact barline!
          this.scheduleOriginTime = endAudioTime;
          this.triggered.clear();
          scheduledWrap = true;
          const wrapDelay = Math.max(0, (endAudioTime - now) * 1000);
          this.trackTimer(() => {
            if (this.playing && gen === this.loopGen) {
              this.displayOriginTime = endAudioTime;
              if (this.activeHandles.size > 16) {
                const trim = Array.from(this.activeHandles).slice(0, this.activeHandles.size - 8);
                trim.forEach((h) => {
                  try { h.stop?.(); } catch { /* ignore */ }
                  this.activeHandles.delete(h);
                });
              }
            }
          }, wrapDelay);
        } else {
          // Stop scheduling new notes, but KEEP visualTimers & playing=true until endAudioTime actually arrives!
          this.stopSchedulerInterval();
          const tailStartMs = Math.max(0, (endAudioTime - now) * 1000);
          this.trackTimer(() => {
            if (gen !== this.loopGen || !this.playing) return;
            this.currentBeat = this.score.totalBeats;
            this.playing = false;
            this.endingTail = true;
            this.tailAlpha = 1.0;
            this.onStateChange?.('tail');
            this.tailTimer = window.setTimeout(() => {
              if (gen !== this.loopGen) return;
              this.endingTail = false;
              this.stopAllVoices();
              this.onStateChange?.('ended');
            }, 3200);
          }, tailStartMs);
        }
      }
      if (!scheduledWrap) break;
    }
  }

  async togglePlay() {
    if (this.playing) {
      this.pause();
      return false;
    }
    await this.ensureStarted();

    // Wait briefly (up to 3.5s) for real VSCO 2 CE samples on first play so Bar 1 never starts on synth & jumps!
    if (this.loadingSamples && this.loadPromise) {
      this.onStateChange?.('loading');
      await Promise.race([
        this.loadPromise.catch(() => {}),
        new Promise((resolve) => window.setTimeout(resolve, 3500)),
      ]);
      if (this.disposed) return false;
    }

    window.clearTimeout(this.tailTimer);
    this.endingTail = false;
    this.tailAlpha = 0;
    this.targetSilence = 1.0;

    if (this.silenceBus && this.ctx) {
      const now = this.ctx.currentTime;
      this.silenceBus.gain.cancelScheduledValues(now);
      this.silenceBus.gain.setTargetAtTime(1, now, 0.06);
    }
    if (this.currentBeat >= this.score.totalBeats - 0.15) {
      this.reset();
    } else {
      this.stopAllVoices();
      this.triggered.clear();
      this.score.events.forEach((ev, idx) => {
        if (ev[3] < this.currentBeat) this.triggered.add(idx);
      });
    }
    this.playing = true;
    this.startScheduler();
    this.onStateChange?.('playing');
    return true;
  }

  pause({ keepGlass = false, immediate = false } = {}) {
    if (this.playing && this.ctx) {
      this.currentBeat = Math.max(
        0,
        Math.min(this.score.totalBeats, this.secToBeat(this.ctx.currentTime - this.displayOriginTime))
      );
    }
    this.playing = false;
    this.endingTail = false;
    this.loopGen += 1;
    this.stopScheduler();
    window.clearTimeout(this.tailTimer);
    this.targetSilence = keepGlass ? 1.0 : 0.08;

    if (immediate) {
      this.stopAllVoices({ includeGlass: !keepGlass });
    } else {
      if (this.silenceBus && this.ctx) {
        const now = this.ctx.currentTime;
        this.silenceBus.gain.cancelScheduledValues(now);
        this.silenceBus.gain.setValueAtTime(Math.max(0.0001, this.silenceBus.gain.value), now);
        this.silenceBus.gain.linearRampToValueAtTime(0.0001, now + 0.45);
      }
      this.trackTimer(() => {
        if (!this.playing) this.stopAllVoices({ includeGlass: !keepGlass });
      }, 500);
    }
    this.onStateChange?.('paused');
  }

  reset() {
    window.clearTimeout(this.tailTimer);
    this.endingTail = false;
    this.tailAlpha = 0;
    this.currentBeat = 0;
    this.triggered.clear();
    this.stopAllVoices();
    if (this.playing && this.ctx) {
      this.displayOriginTime = this.ctx.currentTime;
      this.scheduleOriginTime = this.ctx.currentTime;
      this.loopGen += 1;
      this.runLookahead();
    } else {
      this.energy = 0;
      this.voiceLevels.fill(0);
    }
  }

  seek(beat) {
    window.clearTimeout(this.tailTimer);
    this.endingTail = false;
    this.currentBeat = Math.max(0, Math.min(this.score.totalBeats, Number(beat) || 0));
    this.triggered.clear();
    this.score.events.forEach((ev, idx) => {
      if (ev[3] < this.currentBeat) this.triggered.add(idx);
    });
    this.stopAllVoices();
    if (this.playing && this.ctx) {
      const origin = this.ctx.currentTime - this.beatToSec(this.currentBeat);
      this.displayOriginTime = origin;
      this.scheduleOriginTime = origin;
      this.loopGen += 1;
      this.runLookahead();
    }
  }

  step() {
    this.silenceFactor += (this.targetSilence - this.silenceFactor) * (this.playing ? 0.08 : 0.04);

    if (this.playing && this.ctx) {
      const beatNow = this.secToBeat(this.ctx.currentTime - this.displayOriginTime);
      this.currentBeat = this.loop
        ? ((beatNow % this.score.totalBeats) + this.score.totalBeats) % this.score.totalBeats
        : Math.max(0, Math.min(this.score.totalBeats, beatNow));
      const barIdx = Math.min(this.score.totalBars - 1, Math.floor(this.currentBeat / 4));
      const dynTarget = this.score.barVelocityScale[barIdx] || 0.6;
      this.dynamicLevel += (dynTarget - this.dynamicLevel) * 0.08;
    } else if (this.endingTail) {
      this.tailAlpha *= 0.985;
      this.dynamicLevel *= 0.985;
    } else {
      this.dynamicLevel += (0.24 - this.dynamicLevel) * 0.03;
    }

    if (this.analyser && this.timeData && this.floatTimeData) {
      this.analyser.getByteTimeDomainData(this.timeData);
      this.analyser.getByteFrequencyData(this.freqData);
      this.analyser.getFloatTimeDomainData(this.floatTimeData);
      let sum = 0;
      let peak = 0;
      for (let i = 0; i < this.floatTimeData.length; i++) {
        const v = this.floatTimeData[i];
        const a = Math.abs(v);
        if (a > peak) peak = a;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / this.floatTimeData.length);
      if (peak > this.maxPeakSeen) this.maxPeakSeen = peak;
      this.lastPeakDb = peak > 1e-6 ? 20 * Math.log10(peak) : -100;
      this.lastRmsDb = rms > 1e-6 ? 20 * Math.log10(rms) : -100;
      this.energy += (Math.min(1, rms * 4.8) - this.energy) * 0.16;
    } else {
      this.energy *= 0.9;
    }

    for (let i = 0; i < 4; i++) {
      this.voiceLevels[i] *= this.endingTail ? 0.97 : 0.93;
    }

    return {
      energy: this.energy,
      dynamicLevel: this.dynamicLevel,
      silenceFactor: this.silenceFactor,
      barIndex: Math.min(this.score.totalBars - 1, Math.floor(this.currentBeat / 4)),
      beatInBar: (this.currentBeat % 4) + 1,
    };
  }

  debugStats() {
    let sameContext = false;
    try {
      sameContext = Boolean(this.ctx && this.ctx === Tone.getContext().rawContext);
    } catch {
      sameContext = false;
    }
    return {
      initialized: this.initialized,
      sameContext,
      ctxState: this.ctx?.state || 'none',
      engineMode: this.engineMode,
      sourceMode: this.sourceMode,
      reverbMode: this.reverbMode,
      articulation: this.articulation,
      cacheEnabled: this.cacheEnabled,
      cacheHits: this.cacheHits,
      partBanks: { ...this.partBanks },
      versilianGlassLoaded: this.versilianGlassLoaded,
      playing: this.playing,
      currentBeat: Number(this.currentBeat.toFixed(2)),
      activeHandles: this.activeHandles.size,
      peakDb: Number(this.lastPeakDb.toFixed(1)),
      rmsDb: Number(this.lastRmsDb.toFixed(1)),
      maxPeakDb: this.maxPeakSeen > 1e-6 ? Number((20 * Math.log10(this.maxPeakSeen)).toFixed(1)) : -100,
    };
  }

  resetPeakMeter() {
    this.maxPeakSeen = 0;
  }

  dispose() {
    this.disposed = true;
    this.stopScheduler();
    window.clearTimeout(this.tailTimer);
    this.stopAllVoices({ includeGlass: true });
    Object.values(this.susSamplers).forEach((s) => s?.disconnect?.());
    Object.values(this.shortSamplers).forEach((s) => s?.disconnect?.());
    this.glassSampler?.disconnect?.();
    Object.values(this.toneSynths || {}).forEach((s) => s?.dispose?.());
    this.toneGlass?.dispose?.();
  }
}
