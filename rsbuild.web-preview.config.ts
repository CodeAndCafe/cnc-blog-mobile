import { defineConfig } from '@rsbuild/core';
import { pluginReact } from '@rsbuild/plugin-react';
import { pluginLynxShellOptimize } from './android-web-shell/rsbuildOptimize';

export default defineConfig({
  plugins: [
    pluginReact(),
    pluginLynxShellOptimize({
      assetPrefix: '/',
      bundleHref: '/main.web.bundle',
    }),
  ],
  source: {
    entry: {
      index: './web-preview/src/main.tsx',
    },
    tsconfigPath: './web-preview/tsconfig.json',
  },
  html: {
    template: './web-preview/index.html',
    title: 'Code & Cafe Mobile Preview',
  },
  output: {
    distPath: {
      root: 'dist-web-preview',
    },
  },
  server: {
    port: 3002,
    publicDir: [
      {
        name: 'dist',
        copyOnBuild: true,
      },
      {
        name: 'android-web-shell/public',
        copyOnBuild: true,
      },
    ],
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
      '/auth': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
      '/images': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
      '/health': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
});
