import { useState } from '@lynx-js/react';

import brandLogoMark from '../assets/brand/logo-mark-512.png';
import './BrandLogo.scss';

export type BrandLogoVariant = 'header' | 'auth' | 'badge';

export interface BrandLogoProps {
  variant?: BrandLogoVariant;
  compact?: boolean;
  showTagline?: boolean;
  tagline?: string;
}

const DEFAULT_TAGLINE = 'Brewing Ideas. Building Futures.';

export function BrandLogo({
  variant = 'header',
  compact = false,
  showTagline = false,
  tagline = DEFAULT_TAGLINE,
}: BrandLogoProps) {
  const [imgError, setImgError] = useState(false);

  if (variant === 'badge') {
    if (compact) {
      return (
        <view className="brand-logo brand-logo--badge brand-logo--badge-compact">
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
        </view>
      );
    }

    return (
      <view className="brand-logo brand-logo--badge">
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

        <view className="brand-logo-text-col brand-logo-text-col--center">
          <text className="brand-logo-wordmark brand-logo-wordmark--auth" text-maxline="1">
            {'Code '}
            <text className="brand-logo-amp">&amp;</text>
            {' Cafe'}
          </text>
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

      <view className="brand-logo-text-col">
        <text className="brand-logo-wordmark brand-logo-wordmark--header" text-maxline="1">
          {'Code '}
          <text className="brand-logo-amp">&amp;</text>
          {' Cafe'}
        </text>
        {showTagline && !!tagline && (
          <text className="brand-logo-tagline" text-maxline="1">
            {tagline}
          </text>
        )}
      </view>
    </view>
  );
}
