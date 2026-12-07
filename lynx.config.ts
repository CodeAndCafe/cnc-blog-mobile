import { defineConfig } from '@lynx-js/rspeedy';
import { pluginQRCode } from '@lynx-js/qrcode-rsbuild-plugin';
import { pluginReactLynx } from '@lynx-js/react-rsbuild-plugin';
import { pluginSass } from '@rsbuild/plugin-sass';

export default defineConfig({
  source: {
    entry: './src/index.tsx',
  },
  plugins: [
    pluginQRCode({
      schema(url) {
        return `${url}?fullscreen=true`;
      },
    }),
    pluginReactLynx(),
    pluginSass(),
  ],
  output: {
    dataUriLimit: {
      image: 65536,
    },
  },
  environments: {
    web: {
      output: {
        assetPrefix: process.env.LYNX_WEB_ASSET_PREFIX || './',
      },
    },
    lynx: {},
  },
});
