import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['android-web-shell/src/**/*.test.{ts,tsx}'],
  },
});
