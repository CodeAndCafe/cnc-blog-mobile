import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createVitestConfig } from '@lynx-js/react/testing-library/vitest-config';
import { defineConfig, mergeConfig } from 'vitest/config';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const lynxVitestConfig = createVitestConfig();
const lynxVitest5EnvPath = path.resolve(rootDir, 'tests/lynx-vitest-env.mjs');

export default mergeConfig(
  lynxVitestConfig,
  defineConfig({
    plugins: [
      {
        name: 'lynx-vitest5-env-override',
        config() {
          return {
            test: {
              environment: lynxVitest5EnvPath,
            },
          };
        },
      },
    ],
    test: {
      globals: true,
      include: ['src/**/*.test.{ts,tsx}', 'tests/**/*.test.{ts,tsx}'],
    },
  }),
);
