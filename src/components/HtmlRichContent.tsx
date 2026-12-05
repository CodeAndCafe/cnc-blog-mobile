import './HtmlRichContent.scss';

export type RichBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'blockquote'; text: string }
  | { type: 'code'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'image'; src: string; alt?: string }
  | { type: 'divider' };

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ldquo: '\u201C',
  rdquo: '\u201D',
  lsquo: '\u2018',
  rsquo: '\u2019',
  mdash: '\u2014',
  ndash: '\u2013',
  hellip: '\u2026',
  copy: '\u00A9',
  middot: '\u00B7',
};

export function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (full, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : full;
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : full;
    }
    const mapped = NAMED_ENTITIES[entity.toLowerCase()];
    return mapped !== undefined ? mapped : full;
  });
}

function stripInlineHtml(raw: string, preserveWhitespace = false): string {
  const withLineBreaks = raw.replace(/<br\s*\/?>/gi, '\n');
  const withoutTags = withLineBreaks.replace(/<[^>]+>/g, '');
  const decoded = decodeHtmlEntities(withoutTags);
  if (preserveWhitespace) {
    return decoded.replace(/\r\n/g, '\n').replace(/^\n+|\n+$/g, '');
  }
  return decoded
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line, idx, arr) => line.length > 0 || (idx > 0 && idx < arr.length - 1))
    .join('\n')
    .trim();
}

function extractAttr(tagHtml: string, attrName: string): string | undefined {
  const regex = new RegExp(`${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const match = regex.exec(tagHtml);
  if (!match) {
    return undefined;
  }
  const value = match[1] ?? match[2] ?? match[3] ?? '';
  return decodeHtmlEntities(value).trim();
}

function pushTextAndImages(htmlSegment: string, out: RichBlock[]): void {
  const imgRegex = /<img\b[^>]*>/gi;
  let lastIdx = 0;
  let imgMatch: RegExpExecArray | null;

  while ((imgMatch = imgRegex.exec(htmlSegment)) !== null) {
    const before = htmlSegment.slice(lastIdx, imgMatch.index);
    const beforeText = stripInlineHtml(before);
    if (beforeText) {
      out.push({ type: 'paragraph', text: beforeText });
    }
    const src = extractAttr(imgMatch[0], 'src');
    const alt = extractAttr(imgMatch[0], 'alt');
    if (src) {
      out.push({ type: 'image', src, alt });
    }
    lastIdx = imgMatch.index + imgMatch[0].length;
  }

  const tail = htmlSegment.slice(lastIdx);
  const tailText = stripInlineHtml(tail);
  if (tailText) {
    out.push({ type: 'paragraph', text: tailText });
  }
}

export function parseHtmlBlocks(html: string): RichBlock[] {
  if (!html || !html.trim()) {
    return [];
  }

  const cleaned = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .trim();

  if (!cleaned) {
    return [];
  }

  // Plain text without HTML tags
  if (!/<[a-z][\s\S]*>/i.test(cleaned)) {
    return cleaned
      .replace(/\r\n/g, '\n')
      .split(/\n{2,}/)
      .map((chunk) => decodeHtmlEntities(chunk).trim())
      .filter((chunk) => chunk.length > 0)
      .map((text) => ({ type: 'paragraph' as const, text }));
  }

  const blocks: RichBlock[] = [];
  const blockRegex =
    /<(h[1-6]|p|blockquote|pre|ul|ol|div|section|article)\b[^>]*>([\s\S]*?)<\/\1>|<img\b[^>]*>|<hr\b[^>]*>/gi;

  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = blockRegex.exec(cleaned)) !== null) {
    if (match.index > cursor) {
      const looseSegment = cleaned.slice(cursor, match.index);
      pushTextAndImages(looseSegment, blocks);
    }

    const fullTag = match[0];
    const tagName = match[1]?.toLowerCase();
    const innerHtml = match[2] ?? '';

    if (!tagName) {
      if (/^<hr\b/i.test(fullTag)) {
        blocks.push({ type: 'divider' });
      } else if (/^<img\b/i.test(fullTag)) {
        const src = extractAttr(fullTag, 'src');
        const alt = extractAttr(fullTag, 'alt');
        if (src) {
          blocks.push({ type: 'image', src, alt });
        }
      }
    } else if (/^h[1-6]$/.test(tagName)) {
      const level = Number.parseInt(tagName.slice(1), 10) as 1 | 2 | 3 | 4 | 5 | 6;
      const text = stripInlineHtml(innerHtml);
      if (text) {
        blocks.push({ type: 'heading', level, text });
      }
    } else if (tagName === 'blockquote') {
      const text = stripInlineHtml(innerHtml);
      if (text) {
        blocks.push({ type: 'blockquote', text });
      }
    } else if (tagName === 'pre') {
      const text = stripInlineHtml(innerHtml, true);
      if (text) {
        blocks.push({ type: 'code', text });
      }
    } else if (tagName === 'ul' || tagName === 'ol') {
      const items: string[] = [];
      const liRegex = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
      let liMatch: RegExpExecArray | null;
      while ((liMatch = liRegex.exec(innerHtml)) !== null) {
        const itemText = stripInlineHtml(liMatch[1]);
        if (itemText) {
          items.push(itemText);
        }
      }
      if (items.length > 0) {
        blocks.push({ type: 'list', ordered: tagName === 'ol', items });
      }
    } else {
      // p, div, section, article
      if (/<(h[1-6]|p|blockquote|pre|ul|ol)\b/i.test(innerHtml)) {
        blocks.push(...parseHtmlBlocks(innerHtml));
      } else {
        pushTextAndImages(innerHtml, blocks);
      }
    }

    cursor = match.index + fullTag.length;
  }

  if (cursor < cleaned.length) {
    pushTextAndImages(cleaned.slice(cursor), blocks);
  }

  return blocks;
}

export interface HtmlRichContentProps {
  html: string;
  emptyText?: string;
}

export function HtmlRichContent({ html, emptyText }: HtmlRichContentProps) {
  const blocks = parseHtmlBlocks(html);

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
              <text key={`h-${index}`} className={headingClass}>
                {block.text}
              </text>
            );
          }

          case 'paragraph':
            return (
              <text key={`p-${index}`} className="rich-paragraph">
                {block.text}
              </text>
            );

          case 'blockquote':
            return (
              <view key={`bq-${index}`} className="rich-blockquote">
                <text className="rich-blockquote-text">{block.text}</text>
              </view>
            );

          case 'code':
            return (
              <view key={`code-${index}`} className="rich-code">
                <text className="rich-code-text">{block.text}</text>
              </view>
            );

          case 'list':
            return (
              <view key={`list-${index}`} className="rich-list">
                {block.items.map((item, itemIdx) => (
                  <view key={`li-${index}-${itemIdx}`} className="rich-list-item">
                    <text className="rich-list-bullet">
                      {block.ordered ? `${itemIdx + 1}.` : '•'}
                    </text>
                    <text className="rich-list-text">{item}</text>
                  </view>
                ))}
              </view>
            );

          case 'image':
            return (
              <view key={`img-${index}`} className="rich-image-wrap">
                <image className="rich-image" src={block.src} mode="aspectFill" />
                {!!block.alt && <text className="rich-image-caption">{block.alt}</text>}
              </view>
            );

          case 'divider':
            return <view key={`hr-${index}`} className="rich-divider" />;
        }
      })}
    </view>
  );
}
