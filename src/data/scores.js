import preludeSvgRaw from './preludeVerovio.svg?raw';
import thawSvgRaw from './thawVerovio.svg?raw';
import { PRELUDE_SCORE } from './misolData.js';

const THAW_EVENTS = [
  ['cello', 3, 41, 0, 4, 1], ['viola', 2, 60, 0, 4, 1], ['violin', 1, 69, 0, 2, 1], ['violin', 1, 67, 2, 2, 1], ['flute', 0, 72, 0, 2, 1], ['flute', 0, 76, 2, 2, 1],
  ['cello', 3, 43, 4, 4, 2], ['viola', 2, 59, 4, 4, 2], ['violin', 1, 67, 4, 2, 2], ['violin', 1, 62, 6, 2, 2], ['flute', 0, 74, 4, 2, 2], ['flute', 0, 71, 6, 2, 2],
  ['cello', 3, 40, 8, 4, 3], ['viola', 2, 55, 8, 4, 3], ['violin', 1, 71, 8, 4, 3], ['flute', 0, 79, 8, 2, 3], ['flute', 0, 74, 10, 2, 3],
  ['cello', 3, 45, 12, 4, 4], ['viola', 2, 55, 12, 4, 4], ['violin', 1, 71, 12, 2, 4], ['violin', 1, 69, 14, 2, 4], ['flute', 0, 76, 12, 2, 4], ['flute', 0, 72, 14, 2, 4],
  ['cello', 3, 50, 16, 4, 5], ['viola', 2, 60, 16, 4, 5], ['violin', 1, 69, 16, 4, 5], ['flute', 0, 77, 16, 2, 5], ['flute', 0, 76, 18, 2, 5],
  ['cello', 3, 46, 20, 4, 6], ['viola', 2, 62, 20, 4, 6], ['violin', 1, 65, 20, 4, 6], ['flute', 0, 74, 20, 2, 6], ['flute', 0, 69, 22, 2, 6],
  ['cello', 3, 48, 24, 4, 7], ['viola', 2, 58, 24, 4, 7], ['violin', 1, 65, 24, 2, 7], ['violin', 1, 64, 26, 2, 7], ['flute', 0, 72, 24, 2, 7], ['flute', 0, 74, 26, 2, 7],
  ['cello', 3, 41, 28, 4, 8], ['viola', 2, 60, 28, 4, 8], ['violin', 1, 69, 28, 4, 8], ['flute', 0, 76, 28, 2, 8], ['flute', 0, 77, 30, 2, 8],
];

export const SCORE_LIBRARY = [
  {
    ...PRELUDE_SCORE,
    id: 'prelude',
    modeLabel: 'D DORIAN · 8-BAR',
    svgRaw: preludeSvgRaw,
    eventIds: PRELUDE_SCORE.events.map((_, i) => `e-${i}`),
    filename: 'misol-prelude-first-light.svg',
  },
  {
    id: 'thaw',
    modeLabel: 'F LYDIAN · 8-BAR',
    totalBeats: 32,
    totalBars: 8,
    bpmOptions: [66, 76],
    bpmDefault: 66,
    partMeta: PRELUDE_SCORE.partMeta,
    events: THAW_EVENTS,
    eventIds: THAW_EVENTS.map((_, i) => `e-${i}`),
    bassByBar: { 1: 41, 2: 43, 3: 40, 4: 45, 5: 50, 6: 46, 7: 48, 8: 41 },
    chordLabels: ['Fmaj7', 'G6', 'Em7', 'Am9', 'Dm9', 'Bbmaj7', 'C7sus4 → C7', 'Fmaj9'],
    barDynamics: ['pp', 'p', 'p', 'cresc.', 'mp', 'mp→', 'dim.', 'pp'],
    barVelocityScale: [0.56, 0.65, 0.74, 0.88, 0.96, 0.84, 0.70, 0.54],
    dorianClasses: [
      { pc: 5, label: 'F' }, { pc: 7, label: 'G' }, { pc: 9, label: 'A' },
      { pc: 11, label: 'B' }, { pc: 10, label: 'B♭' }, { pc: 0, label: 'C' },
      { pc: 2, label: 'D' }, { pc: 4, label: 'E' },
    ],
    svgRaw: thawSvgRaw,
    filename: 'misol-interlude-first-thaw.svg',
  },
];
