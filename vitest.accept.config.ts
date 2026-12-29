import { defineConfig } from 'vitest/config';

// Acceptance tests: the built CLI and the built consent script against the fixture site.
// They share one fixture server and its switches, so the files run one after another.
export default defineConfig({
  test: {
    include: ['test/acceptance/**/*.accept.test.ts'],
    globalSetup: ['test/helpers/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 180_000,
    hookTimeout: 300_000,
  },
});
