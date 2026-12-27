/**
 * Automated Regression & Audio Safety Test Suite (Playwright)
 * Run after `npm run build && npm run preview`:
 *   npm install -D @playwright/test && npx playwright install chromium
 *   npm run test:e2e
 */
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const URL = process.env.MISOL_URL || 'http://127.0.0.1:4173';

const browser = await chromium.launch();
const consoleErrors = [];

try {
  // 1) Desktop checks: audio safety, VSCO 2 CE Opus + Dattorro, CacheStorage, i18n, multi-movement, XSS, epilogue
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 712 } });
  const page = await ctx.newPage();
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push(err.message));

  await page.goto(URL, { waitUntil: 'networkidle' });
  assert.equal(await page.locator('meta[name="referrer"]').getAttribute('content'), 'strict-origin-when-cross-origin');
  assert.ok(await page.locator('link[rel="manifest"]').count());

  // Audio playback, VSCO 2 CE Opus + DattorroReverb + peak/silence checks
  await page.click('#playBtn');
  await page.waitForFunction(
    () => (document.querySelector('#audio-engine-badge')?.textContent || '').includes('VSCO 2 CE'),
    null,
    { timeout: 15000 }
  );
  await page.waitForTimeout(2500);
  const statsPlay = await page.evaluate(() => window.__misolAudioStats?.());
  assert.equal(statsPlay.sameContext, true, 'Tone.js and smplr must share one AudioContext');
  assert.equal(statsPlay.reverbMode, 'dattorro', 'DattorroReverb AudioWorklet should be active');
  assert.ok(statsPlay.maxPeakDb < -0.5, `Audio peaked too high: ${statsPlay.maxPeakDb} dB`);

  // Pause & confirm silence + zero lingering voices
  await page.click('#playBtn');
  await page.waitForTimeout(1400);
  const statsPause = await page.evaluate(() => window.__misolAudioStats?.());
  assert.ok(statsPause.rmsDb < -50, `Audio did not settle to silence: ${statsPause.rmsDb} dB`);
  assert.equal(statsPause.activeHandles, 0, 'Active voice handles must clear after pause');

  // Switch movement I -> II (初融)
  await page.click('#movementTabs button:nth-child(2)');
  const titleText = await page.locator('#scoreTitle').textContent();
  assert.ok(titleText.includes('初融'), 'Movement II should mount 初融');

  // 6-language selector check (zh-Hant -> ja -> ko -> en -> fr -> zh-Hans -> zh-Hant)
  for (const code of ['ja', 'ko', 'en', 'fr', 'zh-Hans', 'zh-Hant']) {
    await page.selectOption('#langSelect', code);
    assert.equal(await page.locator('html').getAttribute('lang'), code);
  }

  // AIO Dossier & FAQ + llms.txt verification
  assert.equal(await page.locator('#aioStats .aio-stat-card').count(), 4);
  assert.equal(await page.locator('#aioFaqList details.aio-faq-item').count(), 4);
  const llmsResp = await page.request.get(`${URL}/llms.txt`);
  assert.equal(llmsResp.status(), 200);
  assert.ok((await llmsResp.text()).includes('70 permanent resident members'));

  // XSS probe on contact draft textarea
  await page.fill('#draftTextarea', '<img src=x onerror="window.__xss=1">');
  await page.click('#intentTabs button:nth-child(2)');
  await page.click('#intentTabs button:nth-child(1)');
  assert.equal(await page.evaluate(() => window.__xss), undefined);
  assert.equal(await page.locator('#join img').count(), 0);

  // Epilogue focus & Escape check
  await page.click('#openEpilogueBtn');
  await page.waitForTimeout(400);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(800);
  assert.equal(await page.locator('#finaleEpilogue').isHidden(), true);

  // Repeat load CacheStorage check
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.click('#playBtn');
  await page.waitForFunction(
    () => (document.querySelector('#audio-engine-badge')?.textContent || '').includes('快取'),
    null,
    { timeout: 12000 }
  );

  // 2) Mobile 390x844 overflow & label containment check
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(URL, { waitUntil: 'networkidle' });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 1, `Horizontal overflow on mobile: ${overflow}px`);

  assert.equal(consoleErrors.length, 0, `Console errors: ${consoleErrors.join('; ')}`);
  console.log('ALL MISOL P2 E2E REGRESSION CHECKS PASSED');
} finally {
  await browser.close();
}
