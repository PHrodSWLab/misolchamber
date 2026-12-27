import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import createVerovioModule from '../node_modules/verovio/dist/verovio-module.mjs';
import { VerovioToolkit } from '../node_modules/verovio/dist/verovio.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const scores = [
  ['../src/data/preludeScore.mei', '../src/data/preludeVerovio.svg'],
  ['../src/data/thawScore.mei', '../src/data/thawVerovio.svg'],
];

const mod = await createVerovioModule();
const tk = new VerovioToolkit(mod);

tk.setOptions({
  pageWidth: 4050,
  pageHeight: 920,
  scale: 38,
  adjustPageHeight: true,
  adjustPageWidth: false,
  pageMarginTop: 44,
  pageMarginBottom: 44,
  pageMarginLeft: 280,
  pageMarginRight: 60,
  spacingStaff: 5,
  spacingSystem: 8,
  spacingLinear: 0.42,
  spacingNonLinear: 0.4,
  header: 'none',
  footer: 'none',
  breaks: 'none',
  svgViewBox: true,
  svgHtml5: true,
  svgAdditionalAttribute: ['note@xml:id'],
  font: 'Leipzig',
});

for (const [inRel, outRel] of scores) {
  const meiPath = path.resolve(__dirname, inRel);
  const outSvgPath = path.resolve(__dirname, outRel);
  const mei = fs.readFileSync(meiPath, 'utf8');
  tk.loadData(mei);
  let svg = tk.renderToSVG(1);
  svg = svg.replace(/<rect[^>]*fill="#FFFFFF"[^>]*\/>/gi, '');
  svg = svg.replace(/(<svg[^>]*)\s+width="[^"]*"/, '$1');
  svg = svg.replace(/(<svg[^>]*)\s+height="[^"]*"/, '$1');
  fs.writeFileSync(outSvgPath, svg, 'utf8');
  console.log(`Engraved ${path.basename(outSvgPath)} (${svg.length} bytes, Verovio ${tk.getVersion()})`);
}
