import { defineConfig } from '@rsbuild/core';
import { pluginReact } from '@rsbuild/plugin-react';

export default defineConfig({
  plugins: [pluginReact()],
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
  output: {
    assetPrefix: '/_mobile/',
    distPath: {
      root: 'dist-android-web',
    },
    sourceMap: {
      js: false,
      css: false,
    },
  },
  server: {
    publicDir: [
      {
        name: 'dist',
        copyOnBuild: true,
      },
    ],
  },
});
