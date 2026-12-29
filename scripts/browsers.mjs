#!/usr/bin/env node
// The banner's tests in Firefox and WebKit as well: the unit tests next
// to the consent script, and suite B against the fixture site. Chromium runs them in `npm test`
// and `npm run accept`. Needs the browsers: npx playwright install firefox webkit
import { spawnSync } from 'node:child_process';

// The unit tests get 20 seconds each instead of vitest's 5 here. On GitHub's Linux runner WebKit
// needs 3 to 5 seconds for each test that presses keys (Chromium 0.4, this Mac 1): on 2026-12-25 the
// keyboard test took 4.1 to 4.7 seconds in four runs and timed out at 5 in one,
// the double-click test 4.9 in another. 30 repeated runs here failed no assertion. The assertions
// are the same; only the clock is longer. The acceptance config allows 180 seconds already.
const runs = [
  ['vitest', 'run', '--testTimeout=20000', 'src/consent/consent.test.ts'],
  ['vitest', 'run', '-c', 'vitest.accept.config.ts', 'test/acceptance/06-consent.accept.test.ts'],
];
for (const browser of ['firefox', 'webkit']) {
  for (const args of runs) {
    console.log(`\n${browser}: ${args.slice(2).filter((arg) => !arg.startsWith('--')).join(' ')}`);
    const result = spawnSync('npx', args, { stdio: 'inherit', env: { ...process.env, KEKSDOSE_BROWSER: browser } });
    if (result.status !== 0) process.exit(result.status ?? 1);
  }
}
