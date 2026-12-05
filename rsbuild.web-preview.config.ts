import { defineConfig } from '@rsbuild/core';
import { pluginReact } from '@rsbuild/plugin-react';

export default defineConfig({
  plugins: [pluginReact()],
  source: {
    entry: {
      index: './web-preview/src/main.tsx',
    },
    tsconfigPath: './web-preview/tsconfig.json',
  },
  html: {
    template: './web-preview/index.html',
    title: 'CNC Blog Mobile — Lynx Web Preview',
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
        copyOnBuild: false,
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
