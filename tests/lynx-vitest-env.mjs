import { JSDOM } from 'jsdom';
import {
  installLynxTestingEnv,
  uninstallLynxTestingEnv,
} from '../node_modules/@lynx-js/react/testing-library/dist/env/index.js';

const lynxVitest5Environment = {
  name: 'lynxTestingEnv',
  viteEnvironment: 'client',
  async setup(global) {
    const dom = new JSDOM('<!doctype html><html><body></body></html>', {
      url: 'http://localhost:3002/',
    });
    installLynxTestingEnv(global, dom);
    return {
      async teardown(target) {
        uninstallLynxTestingEnv(target);
        dom.window.close();
      },
    };
  },
};

export default lynxVitest5Environment;
