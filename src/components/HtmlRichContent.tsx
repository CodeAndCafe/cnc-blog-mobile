import { useOptionalApp } from '../store/AppContext';
import { NavIcon } from './NavIcons';
import { parseHtmlBlocks, parseRichHtmlBlocks } from './htmlRich/blockParser';
import { decodeHtmlEntities, isSafeExternalHttpsUrl } from './htmlRich/entitiesAndUrls';
import { RichImageBlock, renderInlineRuns } from './htmlRich/RichBlockViews';
import './HtmlRichContent.scss';

export type { InlineRun, RichBlock, RichRenderBlock } from './htmlRich/types';
export { decodeHtmlEntities, parseHtmlBlocks, parseRichHtmlBlocks };

export interface HtmlRichContentProps {
  html: string;
  emptyText?: string;
  optimizeImages?: boolean;
}

export function HtmlRichContent({ html, emptyText, optimizeImages }: HtmlRichContentProps) {
  if (__MAIN_THREAD__) return null;
  const app = useOptionalApp();
  const accentIconColor = 'var(--accent-ink)';
  const mutedIconColor = 'var(--color-05)';

  const handleOpenExternalUrl = (url: string) => {
    'background only';
    const safeUrl = isSafeExternalHttpsUrl(url);
    if (!safeUrl) {
      return;
    }
    if (app?.openExternalUrl) {
      app.openExternalUrl(safeUrl);
      return;
    }
    try {
      if (typeof window !== 'undefined' && typeof window.open === 'function') {
        window.open(safeUrl, '_blank', 'noopener,noreferrer');
      }
    } catch {
      // Ignore in headless runtimes without window.open
    }
  };

  const blocks = parseRichHtmlBlocks(html);

  if (blocks.length === 0) {
    if (!emptyText) {
      return null;
    }
    return (
      <view className="rich-content">
        <text className="rich-empty">{emptyText}</text>
      </view>
    );
  }

  return (
    <view className="rich-content">
      {blocks.map((block, index) => {
        switch (block.type) {
          case 'heading': {
            const headingClass =
              block.level <= 2
                ? 'rich-heading rich-heading--lg'
                : block.level <= 4
                  ? 'rich-heading rich-heading--md'
                  : 'rich-heading rich-heading--sm';
            return (
              <view key={`h-${index}`} className="rich-text-block">
                {renderInlineRuns(block.runs, headingClass, `h-${index}`, handleOpenExternalUrl)}
              </view>
            );
          }

          case 'paragraph':
            return (
              <view key={`p-${index}`} className="rich-text-block">
                {renderInlineRuns(
                  block.runs,
                  'rich-paragraph',
                  `p-${index}`,
                  handleOpenExternalUrl,
                )}
              </view>
            );

          case 'blockquote':
            return (
              <view key={`bq-${index}`} className="rich-blockquote">
                {renderInlineRuns(
                  block.runs,
                  'rich-blockquote-text',
                  `bq-${index}`,
                  handleOpenExternalUrl,
                )}
              </view>
            );

          case 'code':
            return (
              <view key={`code-${index}`} className="rich-code">
                <scroll-view className="rich-code-scroll" scroll-orientation="horizontal">
                  <text className="rich-code-text">{block.text}</text>
                </scroll-view>
              </view>
            );

          case 'list':
            return (
              <view key={`list-${index}`} className="rich-list">
                {block.items.map((itemRuns, itemIdx) => (
                  <view key={`li-${index}-${itemIdx}`} className="rich-list-item">
                    <text className="rich-list-bullet">
                      {block.ordered ? `${itemIdx + 1}.` : '•'}
                    </text>
                    <view className="rich-list-body">
                      {renderInlineRuns(
                        itemRuns,
                        'rich-list-text',
                        `li-${index}-${itemIdx}`,
                        handleOpenExternalUrl,
                      )}
                    </view>
                  </view>
                ))}
              </view>
            );

          case 'image':
            return (
              <RichImageBlock
                key={`img-${index}`}
                src={block.src}
                alt={block.alt}
                mutedIconColor={mutedIconColor}
                optimizeImages={optimizeImages}
              />
            );

          case 'embed':
            return (
              <view
                key={`embed-${index}`}
                className="rich-embed-card"
                bindtap={() => {
                  'background only';
                  handleOpenExternalUrl(block.url);
                }}
              >
                <view className="rich-embed-icon">
                  <NavIcon name="external-link" size={18} color={accentIconColor} />
                </view>
                <view className="rich-embed-meta">
                  <text className="rich-embed-label" text-maxline="1">
                    {block.label}
                  </text>
                  <text className="rich-embed-url" text-maxline="1">
                    {block.url}
                  </text>
                </view>
                <NavIcon name="chevron-right" size={16} color={mutedIconColor} />
              </view>
            );

          case 'table':
            return (
              <view key={`tbl-${index}`} className="rich-table-wrap">
                <scroll-view className="rich-table-scroll" scroll-orientation="horizontal">
                  <view className="rich-table">
                    {block.headers.length > 0 && (
                      <view
                        className={
                          block.rows.length === 0
                            ? 'rich-table-row rich-table-row--head rich-table-row--last'
                            : 'rich-table-row rich-table-row--head'
                        }
                      >
                        {block.headers.map((cell, cellIdx) => (
                          <text
                            key={`th-${index}-${cellIdx}`}
                            className={
                              cellIdx === block.headers.length - 1
                                ? 'rich-table-cell rich-table-cell--head rich-table-cell--last'
                                : 'rich-table-cell rich-table-cell--head'
                            }
                          >
                            {cell}
                          </text>
                        ))}
                      </view>
                    )}
                    {block.rows.map((row, rowIdx) => {
                      const isLastRow = rowIdx === block.rows.length - 1;
                      return (
                        <view
                          key={`tr-${index}-${rowIdx}`}
                          className={
                            isLastRow ? 'rich-table-row rich-table-row--last' : 'rich-table-row'
                          }
                        >
                          {row.map((cell, cellIdx) => (
                            <text
                              key={`td-${index}-${rowIdx}-${cellIdx}`}
                              className={
                                cellIdx === row.length - 1
                                  ? 'rich-table-cell rich-table-cell--last'
                                  : 'rich-table-cell'
                              }
                            >
                              {cell}
                            </text>
                          ))}
                        </view>
                      );
                    })}
                  </view>
                </scroll-view>
              </view>
            );

          case 'divider':
            return <view key={`hr-${index}`} className="rich-divider" />;
        }
      })}
    </view>
  );
}
