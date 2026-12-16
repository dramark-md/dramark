import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/tests/*.test.ts', 'legacy/src/tests/*.test.ts', 'legacy/apps/core/*.test.ts'],
  },
});
