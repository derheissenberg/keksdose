import { defineConfig } from 'vitest/config';

// The launch tests: the live site after a release, or a local build of it before one
// (LAUNCH_TARGET). Read-only, slow on purpose, needs the network, never part of CI.
// See docs/acceptance.md, level 3.
export default defineConfig({
  test: {
    include: ['test/launch/**/*.launch.test.ts'],
    fileParallelism: false,
    testTimeout: 300_000,
    hookTimeout: 60 * 60_000,
  },
});
