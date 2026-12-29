import { defineConfig } from '@rsbuild/core';
import { pluginReact } from '@rsbuild/plugin-react';
import { pluginLynxShellOptimize } from './android-web-shell/rsbuildOptimize';

export default defineConfig({
  plugins: [
    pluginReact(),
    pluginLynxShellOptimize({
      assetPrefix: '/_mobile/',
      bundleHref: '/_mobile/main.web.bundle',
      fingerprintBundle: true,
    }),
  ],
  source: {
    entry: {
      index: './android-web-shell/src/main.tsx',
    },
    tsconfigPath: './android-web-shell/tsconfig.json',
  },
  html: {
    template: './android-web-shell/index.html',
    title: 'Code & Cafe',
  },
  server: {
    publicDir: [
      {
        name: 'android-web-shell/public',
        copyOnBuild: true,
      },
    ],
  },
  output: {
    assetPrefix: '/_mobile/',
    distPath: {
      root: 'dist-android-web',
    },
    overrideBrowserslist: ['chrome >= 98'],
    legalComments: 'none',
    minify: {
      js: true,
      css: true,
      jsOptions: {
        minimizerOptions: {
          compress: {
            passes: 3,
            ecma: 2022,
            drop_debugger: true,
          },
          format: {
            comments: false,
          },
        },
      },
    },
    sourceMap: {
      js: false,
      css: false,
    },
  },
  performance: {
    chunkSplit: {
      strategy: 'split-by-experience',
    },
  },
});
