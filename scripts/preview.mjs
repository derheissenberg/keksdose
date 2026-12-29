#!/usr/bin/env node
// Takes the screenshots in docs/preview from docs/preview/index.html. Run "npm run build" first.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const folder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../docs/preview');
const page = (query) => `${pathToFileURL(path.join(folder, 'index.html')).href}${query}`;
const DESKTOP = { width: 1100, height: 720 };
const PHONE = { width: 375, height: 720 };

const shots = [
  ['banner-light', '?', DESKTOP],
  ['banner-dark', '?dark', DESKTOP],
  ['banner-all-categories', '?all', DESKTOP],
  ['banner-own-colours', '?all&dressed', DESKTOP],
  ['banner-phone', '?', PHONE],
  ['banner-phone-all-categories', '?all', PHONE],
  ['settings-light', '?all', DESKTOP, true],
  ['settings-dark', '?all&dark', DESKTOP, true],
  ['settings-phone', '?all', PHONE, true],
  ['settings-english', '?all&lang=en', DESKTOP, true],
  ['bar-light', '?bar', DESKTOP],
  ['bar-phone', '?bar', PHONE],
  // With the label "Powered by Keksdose" (consent.credit), in English: light and dark, desktop and phone.
  ['label-light', '?credit&lang=en', DESKTOP],
  ['label-dark', '?credit&lang=en&dark', DESKTOP],
  ['label-phone', '?credit&lang=en', PHONE],
  ['label-phone-dark', '?credit&lang=en&dark', PHONE],
  ['label-settings', '?all&credit&lang=en', DESKTOP, true],
];

const browser = await chromium.launch();
await Promise.all(
  shots.map(async ([name, query, viewport, settings]) => {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 2 });
    const tab = await context.newPage();
    await tab.goto(page(query));
    await tab.locator('[data-keksdose="banner"]').waitFor();
    await tab.waitForTimeout(400); // the card has slid in
    if (settings) {
      await tab.click('[data-keksdose="settings"]');
      await tab.mouse.move(0, 0); // otherwise a button under the pointer shows its hover state
      await tab.locator('details').nth(2).evaluate((element) => (element.open = true));
    }
    await tab.screenshot({ path: path.join(folder, `${name}.png`) });
    await context.close();
  }),
);
await browser.close();
console.log(`preview: ${shots.length} screenshots in docs/preview`);
