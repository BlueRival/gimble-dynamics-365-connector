import { defineConfig } from 'vitest/config';
import metrics from './.github/metrics.json' with { type: 'json' };

export default defineConfig({
  cacheDir: '.cache/vite',
  test: {
    include: ['test/{unit,contract}/**/*.test.ts', 'lint-rules/**/*.test.mjs'],
    environment: 'node',
    isolate: false,
    // The JSON report gives .github/scripts/metrics.mts the test count and the test time.
    reporters: ['default', 'json'],
    outputFile: { json: 'coverage/tests.json' },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov', 'json-summary'],
      include: ['src/**'],
      // Coverage never falls: the limits are the coverage recorded in .github/metrics.json.
      thresholds: metrics.coverage,
    },
  },
});
