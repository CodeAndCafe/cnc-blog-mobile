import type { ThemeMode } from './shellTypes';

export function BrandMarkSvg({ theme }: { theme: ThemeMode }) {
  const leftBracket = theme === 'light' ? '#1c1c1e' : '#f5f5f7';
  const rightBracket = theme === 'light' ? '#636366' : '#a1a1a6';
  const beanHighlight = theme === 'light' ? '#c46d22' : '#e89c5e';
  const beanBase = theme === 'light' ? '#a85218' : '#d9823b';

  return (
    <svg width="46" height="46" viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <path
        d="M 17.5 18 L 5.5 32 L 17.5 46"
        stroke={leftBracket}
        strokeWidth="5.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 46.5 18 L 58.5 32 L 46.5 46"
        stroke={rightBracket}
        strokeWidth="5.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 36.7 14.37 C 30.92 13.65 26.45 20.47 23.49 29.07 C 20.53 37.67 19.85 45.79 24.85 48.79 C 24.73 42.51 26.72 36.74 30.77 31.58 C 34.82 26.41 36.81 20.65 36.7 14.37 Z"
        fill={beanHighlight}
      />
      <path
        d="M 39.15 15.21 C 44.15 18.21 43.47 26.33 40.51 34.93 C 37.55 43.53 33.08 50.35 27.3 49.63 C 27.19 43.35 29.18 37.59 33.23 32.42 C 37.28 27.26 39.27 21.49 39.15 15.21 Z"
        fill={beanBase}
      />
    </svg>
  );
}
