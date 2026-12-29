import { defineConfig } from 'vitest/config';

// Unit tests live next to the code they test: the tool's in src, those of the test helpers beside the helpers.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'test/helpers/**/*.test.ts'],
    passWithNoTests: true,
  },
});
