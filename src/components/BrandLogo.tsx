import { useState } from '@lynx-js/react';

import brandLogoMark from '../assets/brand/logo-mark-512.png';
import { isWinterSnowSeason } from '../lib/winterSeason';
import { useOptionalApp } from '../store/AppContext';
import type { ThemeMode } from '../types/models';
import './BrandLogo.scss';

export type BrandLogoVariant = 'header' | 'auth' | 'badge';

export interface BrandLogoProps {
  variant?: BrandLogoVariant;
  compact?: boolean;
  showTagline?: boolean;
  tagline?: string;
  winterSnow?: boolean;
}

const DEFAULT_TAGLINE = 'Brewing Ideas. Building Futures.';

const SNOW_SVG_URI_CACHE = new Map<string, string>();

function buildEmblemSnowCapUri(theme: ThemeMode, isFallbackBox: boolean): string {
  const key = `emblem|${theme}|${isFallbackBox ? 'box' : 'mark'}`;
  const cached = SNOW_SVG_URI_CACHE.get(key);
  if (cached) {
    return cached;
  }

  const isLight = theme === 'light';
  const strokeColor = isLight ? '#88B0D8' : '#C2E2FF';
  const strokeOpacity = isLight ? '0.84' : '0.66';
  const strokeWidth = isLight ? '1.35' : '1.2';
  const shadeColor = isLight ? '#CEE3FA' : '#D5EAFF';
  const glintColor = isLight ? '#8AB8E6' : '#EBF6FF';
  const dropFill = isLight ? 'rgba(66,102,146,0.18)' : 'rgba(12,24,44,0.26)';

  const bodyMarkup = isFallbackBox
    ? [
        '<defs>',
        '<linearGradient id="fbSnow" x1="0" y1="0" x2="0" y2="1">',
        '<stop offset="0%" stop-color="#FFFFFF"/>',
        '<stop offset="68%" stop-color="#F2F8FF"/>',
        `<stop offset="100%" stop-color="${shadeColor}"/>`,
        '</linearGradient>',
        '</defs>',
        `<path d="M5 12 C8 5 18 3.5 27 5.5 C34 2.8 46 3.5 54 7 C58 8.5 60 11 59 13.5 C56 16.5 50 14.5 46 16.2 C41 18.2 37 14 31 15.2 C25 16.5 21 18 16 15.8 C11 13.8 6.5 15.2 5 12 Z" fill="${dropFill}" transform="translate(0,1.4)"/>`,
        `<path d="M5 12 C8 5 18 3.5 27 5.5 C34 2.8 46 3.5 54 7 C58 8.5 60 11 59 13.5 C56 16.5 50 14.5 46 16.2 C41 18.2 37 14 31 15.2 C25 16.5 21 18 16 15.8 C11 13.8 6.5 15.2 5 12 Z" fill="url(#fbSnow)" stroke="${strokeColor}" stroke-opacity="${strokeOpacity}" stroke-width="${strokeWidth}" stroke-linejoin="round"/>`,
        `<circle cx="49" cy="2.6" r="1.3" fill="${glintColor}" opacity="0.9"/>`,
      ].join('')
    : [
        '<defs>',
        '<linearGradient id="emSnow" x1="0" y1="0" x2="0" y2="1">',
        '<stop offset="0%" stop-color="#FFFFFF"/>',
        '<stop offset="66%" stop-color="#F4F9FF"/>',
        `<stop offset="100%" stop-color="${shadeColor}"/>`,
        '</linearGradient>',
        '</defs>',
        // Subtle grounding shadows so snow puffs sit naturally on the emblem in both themes
        `<path d="M25.6 19.8 C25.8 14.2 29.8 10.2 34.4 9.8 C38.8 9.4 42.4 11.8 43.4 15.4 C44.0 17.5 42.8 19.4 40.8 19.2 C39.2 19.0 38.2 17.8 36.3 18.2 C34.5 18.6 33.4 20.3 31.3 20.0 C29.4 19.7 28.4 18.5 27.1 19.8 Z" fill="${dropFill}" transform="translate(0,1.4)"/>`,
        `<path d="M12.2 18.4 C13.1 15.3 15.4 13.5 18.0 13.9 C19.8 14.2 20.8 15.8 20.0 17.2 C19.0 18.7 17.1 17.7 15.5 18.7 C14.1 19.5 11.9 19.7 12.2 18.4 Z" fill="${dropFill}" transform="translate(0,1.1)"/>`,
        `<path d="M44.4 17.2 C43.7 15.8 44.7 14.2 46.5 13.9 C49.1 13.5 51.4 15.3 52.3 18.4 C52.6 19.7 50.4 19.5 49.0 18.7 C47.4 17.7 45.4 18.7 44.4 17.2 Z" fill="${dropFill}" transform="translate(0,1.1)"/>`,
        // Left angle bracket top snow cushion
        `<path d="M12.2 18.4 C13.1 15.3 15.4 13.5 18.0 13.9 C19.8 14.2 20.8 15.8 20.0 17.2 C19.0 18.7 17.1 17.7 15.5 18.7 C14.1 19.5 11.9 19.7 12.2 18.4 Z" fill="url(#emSnow)" stroke="${strokeColor}" stroke-opacity="${strokeOpacity}" stroke-width="${strokeWidth}" stroke-linejoin="round"/>`,
        // Right angle bracket top snow cushion
        `<path d="M44.4 17.2 C43.7 15.8 44.7 14.2 46.5 13.9 C49.1 13.5 51.4 15.3 52.3 18.4 C52.6 19.7 50.4 19.5 49.0 18.7 C47.4 17.7 45.4 18.7 44.4 17.2 Z" fill="url(#emSnow)" stroke="${strokeColor}" stroke-opacity="${strokeOpacity}" stroke-width="${strokeWidth}" stroke-linejoin="round"/>`,
        // Main sculpted snow cap perched along the tilted top crown of the coffee bean
        `<path d="M25.6 19.8 C25.8 14.2 29.8 10.2 34.4 9.8 C38.8 9.4 42.4 11.8 43.4 15.4 C44.0 17.5 42.8 19.4 40.8 19.2 C39.2 19.0 38.2 17.8 36.3 18.2 C34.5 18.6 33.4 20.3 31.3 20.0 C29.4 19.7 28.4 18.5 27.1 19.8 Z" fill="url(#emSnow)" stroke="${strokeColor}" stroke-opacity="${strokeOpacity}" stroke-width="${strokeWidth}" stroke-linejoin="round"/>`,
        // Crisp glossy snow top highlight
        '<path d="M28.6 14.4 C30.4 12.1 33.4 11.2 36.8 11.6" fill="none" stroke="#FFFFFF" stroke-width="1.45" stroke-linecap="round" opacity="0.95"/>',
        // Delicate frost glint star and pinpoint sparkle above the emblem crown
        `<path d="M35.5 3.6 L36.3 5.4 L38.1 6.2 L36.3 7.0 L35.5 8.8 L34.7 7.0 L32.9 6.2 L34.7 5.4 Z" fill="${glintColor}" opacity="0.9"/>`,
        `<circle cx="24.0" cy="8.4" r="1.2" fill="${glintColor}" opacity="0.8"/>`,
      ].join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">${bodyMarkup}</svg>`;
  const uri = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  SNOW_SVG_URI_CACHE.set(key, uri);
  return uri;
}

function buildWordmarkSnowDriftUri(theme: ThemeMode): string {
  const key = `wordmark|${theme}`;
  const cached = SNOW_SVG_URI_CACHE.get(key);
  if (cached) {
    return cached;
  }

  const isLight = theme === 'light';
  const strokeColor = isLight ? '#8EB5DC' : '#BFE1FF';
  const strokeOpacity = isLight ? '0.78' : '0.58';
  const strokeWidth = isLight ? '0.95' : '0.85';
  const shadeColor = isLight ? '#D2E6FB' : '#D8ECFF';
  const dropFill = isLight ? 'rgba(68,102,146,0.16)' : 'rgba(8,18,34,0.28)';
  const glintColor = isLight ? '#8AB6E2' : '#EBF6FF';

  // Individual sculpted low-profile snow caps perched directly on the tall crowns of
  // "C" and "d" in "Code" and "C" and "f" in "Cafe" (zero floating gaps over lowercase letters).
  const capCodeC =
    'M3.2 14.2 C3.8 9.4 7.4 7.2 11.4 7.4 C14.8 7.6 17.0 9.6 16.8 11.8 C16.6 13.4 14.6 12.9 12.8 13.2 C10.6 13.5 8.6 15.0 6.8 15.6 C5.2 16.2 2.8 16.2 3.2 14.2 Z';
  const capCodeD =
    'M33.0 13.0 C33.5 8.8 35.8 7.0 38.6 7.2 C41.0 7.4 42.3 9.2 41.8 11.6 C41.3 13.4 39.4 12.8 38.0 13.6 C36.6 14.4 35.4 15.4 34.2 14.5 C33.4 13.9 32.8 13.8 33.0 13.0 Z';
  const capCafeC =
    'M78.0 14.2 C78.6 9.4 82.2 7.2 86.2 7.4 C89.6 7.6 91.8 9.6 91.6 11.8 C91.4 13.4 89.4 12.9 87.6 13.2 C85.4 13.5 83.4 15.0 81.6 15.6 C80.0 16.2 77.6 16.2 78.0 14.2 Z';
  const capCafeF =
    'M103.0 13.0 C103.6 8.6 106.2 6.6 109.2 7.0 C111.8 7.4 113.2 9.2 112.6 11.6 C112.0 13.4 110.2 12.6 108.6 13.6 C107.0 14.4 105.6 15.5 104.3 14.6 C103.4 14.0 102.8 13.9 103.0 13.0 Z';

  const bodyMarkup = [
    '<defs>',
    '<linearGradient id="wmSnow" x1="0" y1="0" x2="0" y2="1">',
    '<stop offset="0%" stop-color="#FFFFFF"/>',
    '<stop offset="65%" stop-color="#F6FAFF"/>',
    `<stop offset="100%" stop-color="${shadeColor}"/>`,
    '</linearGradient>',
    '</defs>',
    // Subtle grounding micro-shadows directly under each letter cap
    `<g fill="${dropFill}" transform="translate(0,1.1)">`,
    `<path d="${capCodeC}"/>`,
    `<path d="${capCodeD}"/>`,
    `<path d="${capCafeC}"/>`,
    `<path d="${capCafeF}"/>`,
    '</g>',
    // Sculpted pearl-white snow caps with soft icy bottom shade and frost hairline rim
    `<g fill="url(#wmSnow)" stroke="${strokeColor}" stroke-opacity="${strokeOpacity}" stroke-width="${strokeWidth}" stroke-linejoin="round">`,
    `<path d="${capCodeC}"/>`,
    `<path d="${capCodeD}"/>`,
    `<path d="${capCafeC}"/>`,
    `<path d="${capCafeF}"/>`,
    '</g>',
    // Crisp white specular ridge glints
    '<path d="M6.8 9.8 C8.8 8.6 11.6 8.5 13.8 9.2" fill="none" stroke="#FFFFFF" stroke-width="1.05" stroke-linecap="round" opacity="0.95"/>',
    '<path d="M35.5 9.5 C37.0 8.5 39.0 8.6 40.2 9.6" fill="none" stroke="#FFFFFF" stroke-width="1.0" stroke-linecap="round" opacity="0.95"/>',
    '<path d="M81.6 9.8 C83.6 8.6 86.4 8.5 88.6 9.2" fill="none" stroke="#FFFFFF" stroke-width="1.05" stroke-linecap="round" opacity="0.95"/>',
    '<path d="M105.6 9.4 C107.2 8.4 109.4 8.5 110.8 9.5" fill="none" stroke="#FFFFFF" stroke-width="1.0" stroke-linecap="round" opacity="0.95"/>',
    // Delicate tiny frost sparkle above the open breathing space over "&"
    `<path d="M62.5 2.0 L63.0 3.3 L64.3 3.8 L63.0 4.3 L62.5 5.6 L62.0 4.3 L60.7 3.8 L62.0 3.3 Z" fill="${glintColor}" opacity="0.82"/>`,
  ].join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="18" viewBox="0 0 120 18" preserveAspectRatio="none">${bodyMarkup}</svg>`;
  const uri = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  SNOW_SVG_URI_CACHE.set(key, uri);
  return uri;
}

export function BrandLogo({
  variant = 'header',
  compact = false,
  showTagline = false,
  tagline = DEFAULT_TAGLINE,
  winterSnow,
}: BrandLogoProps) {
  const [imgError, setImgError] = useState(false);
  const app = useOptionalApp();
  const showWinterSnow =
    winterSnow ?? Boolean(app ? app.isWinterSeason && app.snowfallEnabled : isWinterSnowSeason());
  const theme: ThemeMode = app?.theme ?? 'dark';

  const emblemSnowUri = showWinterSnow ? buildEmblemSnowCapUri(theme, imgError) : '';
  const wordmarkSnowUri =
    showWinterSnow && (variant === 'header' || variant === 'auth')
      ? buildWordmarkSnowDriftUri(theme)
      : '';

  if (variant === 'badge') {
    const badgeTheme: ThemeMode = 'dark';
    const badgeSnowUri = showWinterSnow ? buildEmblemSnowCapUri(badgeTheme, imgError) : '';

    if (compact) {
      return (
        <view className="brand-logo brand-logo--badge brand-logo--badge-compact">
          <view className="brand-logo-mark-wrap brand-logo-mark-wrap--badge-compact">
            {!imgError ? (
              <image
                className="brand-logo-mark brand-logo-mark--badge-compact"
                src={brandLogoMark}
                mode="aspectFit"
                binderror={() => setImgError(true)}
              />
            ) : (
              <view className="brand-logo-fallback brand-logo-fallback--badge-compact">
                <text className="brand-logo-fallback-text">C&amp;C</text>
              </view>
            )}
            {showWinterSnow && (
              <image
                className={
                  imgError
                    ? 'brand-logo-snow-cap brand-logo-snow-cap--badge-compact brand-logo-snow-cap--fallback'
                    : 'brand-logo-snow-cap brand-logo-snow-cap--badge-compact'
                }
                src={badgeSnowUri}
                mode="aspectFit"
              />
            )}
          </view>
        </view>
      );
    }

    return (
      <view className="brand-logo brand-logo--badge">
        <view className="brand-logo-mark-wrap brand-logo-mark-wrap--badge">
          {!imgError ? (
            <image
              className="brand-logo-mark brand-logo-mark--badge"
              src={brandLogoMark}
              mode="aspectFit"
              binderror={() => setImgError(true)}
            />
          ) : (
            <view className="brand-logo-fallback brand-logo-fallback--badge">
              <text className="brand-logo-fallback-text">C&amp;C</text>
            </view>
          )}
          {showWinterSnow && (
            <image
              className={
                imgError
                  ? 'brand-logo-snow-cap brand-logo-snow-cap--badge brand-logo-snow-cap--fallback'
                  : 'brand-logo-snow-cap brand-logo-snow-cap--badge'
              }
              src={badgeSnowUri}
              mode="aspectFit"
            />
          )}
        </view>
        <text className="brand-logo-wordmark brand-logo-wordmark--badge" text-maxline="1">
          {'CODE '}
          <text className="brand-logo-amp brand-logo-amp--badge">&amp;</text>
          {' CAFE'}
        </text>
      </view>
    );
  }

  if (variant === 'auth') {
    return (
      <view className="brand-logo brand-logo--auth">
        <view className="brand-logo-mark-wrap brand-logo-mark-wrap--auth">
          {!imgError ? (
            <image
              className="brand-logo-mark brand-logo-mark--auth"
              src={brandLogoMark}
              mode="aspectFit"
              binderror={() => setImgError(true)}
            />
          ) : (
            <view className="brand-logo-fallback brand-logo-fallback--auth">
              <text className="brand-logo-fallback-text brand-logo-fallback-text--auth">C&amp;C</text>
            </view>
          )}
          {showWinterSnow && (
            <image
              className={
                imgError
                  ? 'brand-logo-snow-cap brand-logo-snow-cap--auth brand-logo-snow-cap--fallback'
                  : 'brand-logo-snow-cap brand-logo-snow-cap--auth'
              }
              src={emblemSnowUri}
              mode="aspectFit"
            />
          )}
        </view>

        <view className="brand-logo-text-col brand-logo-text-col--center">
          <view className="brand-logo-wordmark-wrap brand-logo-wordmark-wrap--auth">
            <text className="brand-logo-wordmark brand-logo-wordmark--auth" text-maxline="1">
              {'Code '}
              <text className="brand-logo-amp">&amp;</text>
              {' Cafe'}
            </text>
            {showWinterSnow && (
              <image
                className="brand-logo-wordmark-snow brand-logo-wordmark-snow--auth"
                src={wordmarkSnowUri}
                mode="scaleToFill"
              />
            )}
          </view>
          {showTagline && !!tagline && (
            <text className="brand-logo-tagline brand-logo-tagline--center" text-maxline="2">
              {tagline}
            </text>
          )}
        </view>
      </view>
    );
  }

  return (
    <view className="brand-logo brand-logo--header">
      <view className="brand-logo-mark-wrap brand-logo-mark-wrap--header">
        {!imgError ? (
          <image
            className="brand-logo-mark brand-logo-mark--header"
            src={brandLogoMark}
            mode="aspectFit"
            binderror={() => setImgError(true)}
          />
        ) : (
          <view className="brand-logo-fallback brand-logo-fallback--header">
            <text className="brand-logo-fallback-text">C&amp;C</text>
          </view>
        )}
        {showWinterSnow && (
          <image
            className={
              imgError
                ? 'brand-logo-snow-cap brand-logo-snow-cap--header brand-logo-snow-cap--fallback'
                : 'brand-logo-snow-cap brand-logo-snow-cap--header'
            }
            src={emblemSnowUri}
            mode="aspectFit"
          />
        )}
      </view>

      <view className="brand-logo-text-col">
        <view className="brand-logo-wordmark-wrap brand-logo-wordmark-wrap--header">
          <text className="brand-logo-wordmark brand-logo-wordmark--header" text-maxline="1">
            {'Code '}
            <text className="brand-logo-amp">&amp;</text>
            {' Cafe'}
          </text>
          {showWinterSnow && (
            <image
              className="brand-logo-wordmark-snow brand-logo-wordmark-snow--header"
              src={wordmarkSnowUri}
              mode="scaleToFill"
            />
          )}
        </view>
        {showTagline && !!tagline && (
          <text className="brand-logo-tagline" text-maxline="1">
            {tagline}
          </text>
        )}
      </view>
    </view>
  );
}
