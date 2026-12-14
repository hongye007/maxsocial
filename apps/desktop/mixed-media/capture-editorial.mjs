import { chromium } from 'playwright-core';
import { writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const directory = resolve(process.argv[2]);
const subject = process.argv[3];
const demos = {
  factory: 'https://raw.githubusercontent.com/AirsupHQ/factory-skill/HEAD/examples/ebike-motors/ebike-motors.html',
  anima: 'https://raw.githubusercontent.com/Garinmckayl/anima/HEAD/examples/dopamine-receptors/dopamine-receptors.html'
};
if (!Object.hasOwn(demos, subject)) throw new Error('Unknown official demo.');
const url = demos[subject];
const response = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: 'error' });
if (!response.ok || !response.body) throw new Error('Official demo unavailable.');
const reader = response.body.getReader();
const chunks = [];
let length = 0;
try {
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > 3_000_000) throw new Error('Official demo exceeds the size limit.');
    chunks.push(value);
  }
} finally {
  await reader.cancel();
}
const html = Buffer.concat(chunks);

const viewport = { width: 960, height: subject === 'anima' ? 980 : 760 };
const browser = await chromium.launch({ channel: 'chrome', headless: true,
  args: ['--enable-unsafe-swiftshader', '--window-size=1100,1200'] });
try {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block',
    acceptDownloads: false, recordVideo: { dir: directory, size: viewport } });
  // Run the public standalone example with no authenticated profile or outbound requests.
  await context.route('**/*', route => route.request().isNavigationRequest() && route.request().url() === url
    ? route.fulfill({ body: html, contentType: 'text/html; charset=utf-8' }) : route.abort());
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20_000 });
  let control, result, operation;
  if (subject === 'factory') {
    await page.waitForFunction(() => {
      const panel = document.querySelector('#fs-list');
      return panel && Number(getComputedStyle(panel).opacity) >= .99;
    }, undefined, { timeout: 15000 });
    await page.locator('.fs-st').filter({ hasText: /lamination press/i }).first().click({ timeout: 12000 });
    control = page.locator('[data-a="ct"]');
    result = page.locator('#fs-fc');
    await control.press('ArrowRight');
    await control.press('ArrowLeft');
    await result.locator('b').first().waitFor({ timeout: 8000 });
    operation = 'Home';
  } else {
    control = page.locator('#anta');
    result = page.locator('[data-readout]');
    operation = 'Space';
  }
  await control.scrollIntoViewIfNeeded();
  const readControl = async () => subject === 'anima' ? String(await control.isChecked()) : control.inputValue();
  const before = { value: await readControl(), text: await result.innerText() };
  const position = await control.boundingBox();
  const now = () => page.evaluate(() => performance.timeOrigin + performance.now());
  const start = await now();
  await page.waitForTimeout(950);
  const action = await now();
  await control.press(operation);
  await page.waitForFunction(({ subject, text }) => {
    const selector = subject === 'factory' ? '#fs-fc b' : '[data-readout]';
    const element = document.querySelector(selector);
    const output = subject === 'factory' ? element?.parentElement?.innerText : element?.textContent;
    return output && output.trim() !== text.trim();
  }, { subject, text: before.text }, { timeout: 8000 });
  const changed = await now();
  const after = { value: await readControl(), text: await result.innerText() };
  const resultBox = await result.boundingBox();
  if (!position || !resultBox || !before.text || !after.text || before.text === after.text ||
      before.value === after.value) throw new Error('The official demo did not produce an observable change.');
  await page.waitForTimeout(2100);
  const end = await now();
  await context.close();
  const file = subject + '-operation.webm';
  await page.video().saveAs(resolve(directory, file));
  await writeFile(resolve(directory, subject + '-operation.json'), JSON.stringify({
    url, file, viewport, sourceSha256: createHash('sha256').update(html).digest('hex'),
    elapsed: (end - start) / 1000, actionOffset: (action - start) / 1000,
    resultOffset: (changed - start) / 1000, position, resultBox, before, after
  }));
} finally {
  await browser.close();
}
