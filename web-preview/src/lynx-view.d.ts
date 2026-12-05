import type { CSSProperties, DetailedHTMLProps, HTMLAttributes, Ref } from 'react';
import type { LynxViewElement } from '@lynx-js/web-core/client';

interface LynxViewJSXProps
  extends DetailedHTMLProps<HTMLAttributes<LynxViewElement>, LynxViewElement> {
  url?: string;
  src?: string;
  'init-data'?: string;
  'global-props'?: string;
  'transform-vw'?: string | boolean;
  'transform-vh'?: string | boolean;
  'transform-rem'?: string | boolean;
  'transform-sp'?: string | boolean;
  style?: CSSProperties;
  ref?: Ref<LynxViewElement>;
}

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'lynx-view': LynxViewJSXProps;
    }
  }
}

export {};
