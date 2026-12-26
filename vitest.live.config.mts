import { defineConfig } from 'vitest/config';

// The live tests, run against an account of the CRM by `npm run test:live`. Never part of `npm test`.
export default defineConfig({
  cacheDir: '.cache/vite',
  test: {
    include: ['test/live/**/*.test.ts'],
    environment: 'node',
    // A run says which address to open for the sign-in. Vitest would hold that back until the test ends.
    disableConsoleIntercept: true,
    // A live run waits for the CRM, which can take minutes.
    testTimeout: 30 * 60 * 1000,
  },
});
