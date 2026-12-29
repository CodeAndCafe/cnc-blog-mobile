import { useEffect, useState } from '@lynx-js/react';

import { getMobileArticleImageSources } from '../../utils/imageOpt';
import { NavIcon } from '../NavIcons';
import type { InlineRun } from './types';

export function renderInlineRuns(
  runs: InlineRun[],
  className: string,
  keyPrefix: string,
  onOpenExternalUrl: (url: string) => void,
) {
  if (runs.length === 1 && !runs[0].bold && !runs[0].italic && !runs[0].code && !runs[0].href) {
    return <text className={className}>{runs[0].text}</text>;
  }

  return (
    <text className={className}>
      {runs.map((run, idx) => {
        if (!run.bold && !run.italic && !run.code && !run.href) {
          return run.text;
        }
        const runClasses = [
          run.bold ? 'rich-inline-bold' : '',
          run.italic ? 'rich-inline-italic' : '',
          run.code ? 'rich-inline-code' : '',
          run.href ? 'rich-inline-link' : '',
        ]
          .filter(Boolean)
          .join(' ');

        return (
          <text
            key={`${keyPrefix}-${idx}`}
            className={runClasses}
            bindtap={
              run.href
                ? () => {
                    'background only';
                    onOpenExternalUrl(run.href!);
                  }
                : undefined
            }
          >
            {run.text}
          </text>
        );
      })}
    </text>
  );
}

export interface RichImageBlockProps {
  src: string;
  alt?: string;
  mutedIconColor: string;
  optimizeImages?: boolean;
}

export function RichImageBlock({
  src,
  alt,
  mutedIconColor,
  optimizeImages,
}: RichImageBlockProps) {
  if (__MAIN_THREAD__) return null;
  const imgSources = optimizeImages
    ? getMobileArticleImageSources(src)
    : { src, fallbackSrc: src, isOptimized: false };
  const [useFallback, setUseFallback] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setUseFallback(false);
    setLoaded(false);
    setFailed(false);
  }, [src, optimizeImages]);

  if (failed) {
    return (
      <view className="rich-image-wrap">
        <view className="rich-image-fallback">
          <NavIcon name="info" size={22} color={mutedIconColor} />
          {!!alt && <text className="rich-image-caption">{alt}</text>}
        </view>
      </view>
    );
  }

  const effectiveSrc = useFallback ? imgSources.fallbackSrc : imgSources.src;

  return (
    <view className="rich-image-wrap">
      <view
        className={
          loaded ? 'rich-image-frame' : 'rich-image-frame rich-image-frame--loading'
        }
      >
        <image
          auto-size
          className="rich-image"
          src={effectiveSrc}
          mode="aspectFit"
          bindload={() => {
            'background only';
            setLoaded(true);
          }}
          binderror={() => {
            'background only';
            if (imgSources.isOptimized && !useFallback) {
              setUseFallback(true);
            } else {
              setFailed(true);
            }
          }}
        />
      </view>
      {!!alt && <text className="rich-image-caption">{alt}</text>}
    </view>
  );
}
