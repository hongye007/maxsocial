import { chromium } from 'playwright-core';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const url = 'https://april-zhu.com/tinycharts/draw/refunds.html';
const origin = new URL(url).origin;
const viewport = { width: 960, height: 760 };
const directory = resolve(process.argv[2]);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--window-size=1100,1000'] });
try {
  const context = await browser.newContext({ viewport, acceptDownloads: false, serviceWorkers: 'block',
    recordVideo: { dir: directory, size: viewport } });
  // Replay only this public demo; it has no access to an authenticated browser profile.
  await context.route('**/*', route => new URL(route.request().url()).origin === origin
    && ['GET', 'HEAD'].includes(route.request().method()) ? route.continue() : route.abort());
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20_000 });
  // One fixed recording scale keeps the public demo's bottom control in Chrome's screencast area.
  await page.evaluate(() => { document.documentElement.style.zoom = '.86'; });
  const next = page.getByRole('button', { name: 'Next step →' });
  await next.waitFor({ timeout: 12_000 });
  const before = await page.locator('body').innerText();
  const target = await next.boundingBox();
  if (!target) throw new Error('Demo control has no visible rectangle.');
  await page.screenshot({ path: resolve(directory, 'capture-before.png') });
  const videoTime = async () => (await page.evaluate(() => performance.timeOrigin + performance.now())) / 1000;
  const readyAt = await videoTime();
  await page.waitForTimeout(1800);
  const clickAt = await videoTime();
  await next.click();
  await page.getByText('step 2 of 7 · label emailed', { exact: true }).first().waitFor({ timeout: 6000 }).catch(() => {});
  await page.waitForTimeout(900);
  const after = await page.locator('body').innerText();
  if (!before.includes('form sent') || !after.includes('label emailed')) throw new Error('Demo did not show the expected change.');
  const resultText = page.getByText('Approved: a free return label is emailed.', { exact: true }).first();
  const resultTarget = await resultText.evaluate(element => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const { x, y, width, height } = range.getBoundingClientRect();
    return { x, y, width, height };
  }, undefined, { timeout: 3000 });
  await page.screenshot({ path: resolve(directory, 'capture-after.png') });
  await page.waitForTimeout(2800);
  const elapsed = await videoTime() - readyAt;
  await context.close();
  await page.video().saveAs(resolve(directory, 'capture.webm'));
  await writeFile(resolve(directory, 'capture.json'), JSON.stringify({ url, viewport, target, resultTarget, clickOffset: clickAt - readyAt, elapsed, before, after }));
} finally {
  await browser.close();
}
