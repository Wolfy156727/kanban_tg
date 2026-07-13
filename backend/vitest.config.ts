import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Only the current vitest suites; legacy jest specs under src/tests and
    // any compiled dist copies are excluded.
    include: ['src/__tests__/**/*.test.ts'],
    environment: 'node',
  },
});
