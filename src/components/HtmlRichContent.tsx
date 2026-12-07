import { useEffect, useState } from '@lynx-js/react';

import { resolveMediaUrl } from '../api/client';
import './HtmlRichContent.scss';

export type RichBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'blockquote'; text: string }
  | { type: 'code'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'image'; src: string; alt?: string }
  | { type: 'table'; headers: string[]; rows: string[][] }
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
  bull: '\u2022',
  rarr: '\u2192',
  larr: '\u2190',
  times: '\u00D7',
};

function safeFromCodePoint(code: number): string {
  if (
    !Number.isFinite(code) ||
    !Number.isInteger(code) ||
    code <= 0 ||
    code > 0x10ffff ||
    (code >= 0xd800 && code <= 0xdfff)
  ) {
    return '\uFFFD';
  }
  try {
    return String.fromCodePoint(code);
  } catch {
    return '\uFFFD';
  }
}

export function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (full, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      return safeFromCodePoint(code);
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      return safeFromCodePoint(code);
    }
    const mapped = NAMED_ENTITIES[entity.toLowerCase()];
    return mapped !== undefined ? mapped : full;
  });
}

const RAW_STRIPPED_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'noscript',
  'textarea',
  'xmp',
]);

const NESTED_STRIPPED_TAGS = new Set(['svg', 'object', 'template', 'math']);

const VOID_STRIPPED_TAGS = new Set(['embed', 'param', 'source', 'track']);

const VOID_TAGS = new Set([
  'img',
  'hr',
  'br',
  'input',
  'meta',
  'link',
  'area',
  'base',
  'col',
  'embed',
  'param',
  'source',
  'track',
  'wbr',
]);

const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

const CONTAINER_TAGS = new Set([
  'div',
  'section',
  'article',
  'main',
  'header',
  'footer',
  'aside',
  'nav',
  'details',
  'summary',
]);

type HtmlToken =
  | { kind: 'text'; value: string }
  | { kind: 'open'; tag: string; attrs: Record<string, string>; selfClosing: boolean }
  | { kind: 'close'; tag: string };

interface HtmlElementNode {
  kind: 'element';
  tag: string;
  attrs: Record<string, string>;
  children: HtmlNode[];
}

interface HtmlTextNode {
  kind: 'text';
  value: string;
}

type HtmlNode = HtmlElementNode | HtmlTextNode;

function isAsciiLetter(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isTagNameChar(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    (code >= 48 && code <= 57) ||
    ch === '-' ||
    ch === ':' ||
    ch === '_'
  );
}

function isWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f';
}

function findRawCloseTagEnd(input: string, fromIdx: number, tagName: string): number {
  const lowerInput = input.toLowerCase();
  const needle = `</${tagName}`;
  let searchPos = fromIdx;

  while (searchPos < lowerInput.length) {
    const idx = lowerInput.indexOf(needle, searchPos);
    if (idx === -1) {
      return input.length;
    }
    let after = idx + needle.length;
    if (after >= lowerInput.length) {
      return input.length;
    }
    const boundary = lowerInput[after];
    if (boundary === '>' || isWhitespace(boundary) || boundary === '/') {
      while (after < lowerInput.length && lowerInput[after] !== '>') {
        after += 1;
      }
      return after < lowerInput.length ? after + 1 : input.length;
    }
    searchPos = idx + 2;
  }

  return input.length;
}

function findNestedStripEnd(input: string, fromIdx: number, tagName: string): number {
  const lowerInput = input.toLowerCase();
  let pos = fromIdx;
  let depth = 1;

  while (pos < lowerInput.length && depth > 0) {
    const nextLt = lowerInput.indexOf('<', pos);
    if (nextLt === -1) {
      return input.length;
    }
    if (lowerInput.startsWith('<!--', nextLt)) {
      const commentEnd = lowerInput.indexOf('-->', nextLt + 4);
      pos = commentEnd === -1 ? input.length : commentEnd + 3;
      continue;
    }

    const isClose = lowerInput[nextLt + 1] === '/';
    let nameStart = isClose ? nextLt + 2 : nextLt + 1;
    while (isClose && nameStart < lowerInput.length && isWhitespace(lowerInput[nameStart])) {
      nameStart += 1;
    }
    let nameEnd = nameStart;
    while (nameEnd < lowerInput.length && isTagNameChar(lowerInput[nameEnd])) {
      nameEnd += 1;
    }
    const foundName = lowerInput.slice(nameStart, nameEnd);

    // Scan to end of tag respecting quotes
    let scan = nameEnd;
    let quote: string | null = null;
    while (scan < lowerInput.length) {
      const ch = lowerInput[scan];
      if (quote) {
        if (ch === quote) {
          quote = null;
        }
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        break;
      }
      scan += 1;
    }
    const tagEnd = scan < lowerInput.length ? scan + 1 : input.length;

    if (foundName === tagName) {
      if (isClose) {
        depth -= 1;
      } else {
        const beforeGt = scan > 0 ? lowerInput[scan - 1] : '';
        if (beforeGt !== '/') {
          depth += 1;
        }
      }
    }
    pos = tagEnd;
  }

  return pos;
}

function parseAttributes(rawAttrSlice: string): { attrs: Record<string, string>; selfClosing: boolean } {
  const attrs: Record<string, string> = {};
  let i = 0;
  const len = rawAttrSlice.length;
  let selfClosing = false;

  while (i < len) {
    while (i < len && isWhitespace(rawAttrSlice[i])) {
      i += 1;
    }
    if (i >= len) {
      break;
    }
    if (rawAttrSlice[i] === '/') {
      selfClosing = true;
      i += 1;
      continue;
    }

    const nameStart = i;
    while (
      i < len &&
      !isWhitespace(rawAttrSlice[i]) &&
      rawAttrSlice[i] !== '=' &&
      rawAttrSlice[i] !== '/' &&
      rawAttrSlice[i] !== '>'
    ) {
      i += 1;
    }
    const attrName = rawAttrSlice.slice(nameStart, i).toLowerCase();
    if (!attrName) {
      i += 1;
      continue;
    }

    while (i < len && isWhitespace(rawAttrSlice[i])) {
      i += 1;
    }

    let attrValue = '';
    if (i < len && rawAttrSlice[i] === '=') {
      i += 1;
      while (i < len && isWhitespace(rawAttrSlice[i])) {
        i += 1;
      }
      if (i < len && (rawAttrSlice[i] === '"' || rawAttrSlice[i] === "'")) {
        const quote = rawAttrSlice[i];
        i += 1;
        const valStart = i;
        while (i < len && rawAttrSlice[i] !== quote) {
          i += 1;
        }
        attrValue = rawAttrSlice.slice(valStart, i);
        if (i < len && rawAttrSlice[i] === quote) {
          i += 1;
        }
      } else {
        const valStart = i;
        while (i < len && !isWhitespace(rawAttrSlice[i]) && rawAttrSlice[i] !== '>') {
          i += 1;
        }
        attrValue = rawAttrSlice.slice(valStart, i);
      }
    }

    attrs[attrName] = decodeHtmlEntities(attrValue).trim();
  }

  return { attrs, selfClosing };
}

function tokenizeHtml(input: string): HtmlToken[] {
  const tokens: HtmlToken[] = [];
  const len = input.length;
  let i = 0;
  let textStart = 0;

  const flushText = (endIdx: number) => {
    if (endIdx > textStart) {
      tokens.push({ kind: 'text', value: input.slice(textStart, endIdx) });
    }
  };

  while (i < len) {
    const lt = input.indexOf('<', i);
    if (lt === -1) {
      flushText(len);
      break;
    }

    // HTML comment: <!-- ... -->
    if (input.startsWith('<!--', lt)) {
      flushText(lt);
      const commentEnd = input.indexOf('-->', lt + 4);
      i = commentEnd === -1 ? len : commentEnd + 3;
      textStart = i;
      continue;
    }

    // Doctype / CDATA / processing instruction
    if (lt + 1 < len && (input[lt + 1] === '!' || input[lt + 1] === '?')) {
      flushText(lt);
      const gt = input.indexOf('>', lt + 2);
      i = gt === -1 ? len : gt + 1;
      textStart = i;
      continue;
    }

    // Closing tag: </tagName ...>
    if (lt + 1 < len && input[lt + 1] === '/') {
      let nameStart = lt + 2;
      while (nameStart < len && isWhitespace(input[nameStart])) {
        nameStart += 1;
      }
      if (nameStart < len && isAsciiLetter(input[nameStart])) {
        let nameEnd = nameStart;
        while (nameEnd < len && isTagNameChar(input[nameEnd])) {
          nameEnd += 1;
        }
        const tag = input.slice(nameStart, nameEnd).toLowerCase();
        const gt = input.indexOf('>', nameEnd);
        flushText(lt);
        if (!RAW_STRIPPED_TAGS.has(tag) && !NESTED_STRIPPED_TAGS.has(tag) && !VOID_STRIPPED_TAGS.has(tag)) {
          tokens.push({ kind: 'close', tag });
        }
        i = gt === -1 ? len : gt + 1;
        textStart = i;
        continue;
      }
      // Stray '</' not starting a tag
      i = lt + 1;
      continue;
    }

    // Opening tag: <tagName ...>
    if (lt + 1 < len && isAsciiLetter(input[lt + 1])) {
      let nameEnd = lt + 1;
      while (nameEnd < len && isTagNameChar(input[nameEnd])) {
        nameEnd += 1;
      }
      const tag = input.slice(lt + 1, nameEnd).toLowerCase();

      // Scan to matching '>' respecting quotes
      let scan = nameEnd;
      let quote: string | null = null;
      while (scan < len) {
        const ch = input[scan];
        if (quote) {
          if (ch === quote) {
            quote = null;
          }
        } else if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (ch === '>') {
          break;
        }
        scan += 1;
      }

      if (scan >= len) {
        // Unclosed opening tag: if it's a dangerous tag, drop everything to EOF
        if (RAW_STRIPPED_TAGS.has(tag) || NESTED_STRIPPED_TAGS.has(tag) || VOID_STRIPPED_TAGS.has(tag)) {
          flushText(lt);
          textStart = len;
          break;
        }
        // Otherwise treat as literal text
        i = lt + 1;
        continue;
      }

      flushText(lt);
      const rawAttrSlice = input.slice(nameEnd, scan);
      const { attrs, selfClosing } = parseAttributes(rawAttrSlice);
      const afterTag = scan + 1;

      if (VOID_STRIPPED_TAGS.has(tag)) {
        i = afterTag;
        textStart = i;
        continue;
      }

      if (RAW_STRIPPED_TAGS.has(tag)) {
        i = selfClosing ? afterTag : findRawCloseTagEnd(input, afterTag, tag);
        textStart = i;
        continue;
      }

      if (NESTED_STRIPPED_TAGS.has(tag)) {
        i = selfClosing ? afterTag : findNestedStripEnd(input, afterTag, tag);
        textStart = i;
        continue;
      }

      tokens.push({
        kind: 'open',
        tag,
        attrs,
        selfClosing: selfClosing || VOID_TAGS.has(tag),
      });
      i = afterTag;
      textStart = i;
      continue;
    }

    // Stray '<' not followed by a valid tag
    i = lt + 1;
  }

  return tokens;
}

function buildHtmlTree(tokens: HtmlToken[]): HtmlNode[] {
  const root: HtmlElementNode = { kind: 'element', tag: '#root', attrs: {}, children: [] };
  const stack: HtmlElementNode[] = [root];

  const top = () => stack[stack.length - 1];

  const popIfTop = (tagSet: ReadonlySet<string>) => {
    while (stack.length > 1 && tagSet.has(top().tag)) {
      stack.pop();
    }
  };

  const P_SET = new Set(['p']);
  const LI_SET = new Set(['li']);
  const CELL_SET = new Set(['td', 'th']);
  const ROW_AND_CELL_SET = new Set(['td', 'th', 'tr']);

  for (const token of tokens) {
    if (token.kind === 'text') {
      top().children.push({ kind: 'text', value: token.value });
      continue;
    }

    if (token.kind === 'open') {
      if (token.tag === 'p') {
        popIfTop(P_SET);
      } else if (token.tag === 'li') {
        popIfTop(LI_SET);
      } else if (token.tag === 'td' || token.tag === 'th') {
        popIfTop(CELL_SET);
      } else if (token.tag === 'tr') {
        popIfTop(ROW_AND_CELL_SET);
      }

      const node: HtmlElementNode = {
        kind: 'element',
        tag: token.tag,
        attrs: token.attrs,
        children: [],
      };
      top().children.push(node);

      if (!token.selfClosing) {
        stack.push(node);
      }
      continue;
    }

    // Closing tag: find nearest matching element on the stack
    for (let idx = stack.length - 1; idx >= 1; idx -= 1) {
      if (stack[idx].tag === token.tag) {
        stack.length = idx;
        break;
      }
    }
  }

  return root.children;
}

function normalizeInlineText(raw: string, preserveWhitespace = false): string {
  const decoded = decodeHtmlEntities(raw);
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

function collectPlainText(nodes: HtmlNode[], preserveWhitespace = false): string {
  const parts: string[] = [];

  const walk = (list: HtmlNode[]) => {
    for (const node of list) {
      if (node.kind === 'text') {
        parts.push(node.value);
      } else if (node.tag === 'br') {
        parts.push('\n');
      } else if (
        node.tag === 'p' ||
        node.tag === 'div' ||
        node.tag === 'li' ||
        node.tag === 'tr' ||
        HEADING_TAGS.has(node.tag)
      ) {
        if (parts.length > 0 && !parts[parts.length - 1].endsWith('\n')) {
          parts.push('\n');
        }
        walk(node.children);
        if (parts.length > 0 && !parts[parts.length - 1].endsWith('\n')) {
          parts.push('\n');
        }
      } else {
        walk(node.children);
      }
    }
  };

  walk(nodes);
  return normalizeInlineText(parts.join(''), preserveWhitespace);
}

function makeSafeImageBlock(attrs: Record<string, string>, fallbackAlt?: string): RichBlock | null {
  const safeSrc = resolveMediaUrl(attrs.src);
  if (!safeSrc) {
    return null;
  }
  const alt = (attrs.alt || fallbackAlt || '').trim();
  return alt ? { type: 'image', src: safeSrc, alt } : { type: 'image', src: safeSrc };
}

function extractListItems(listNode: HtmlElementNode, depth = 0): string[] {
  const items: string[] = [];
  const prefix = depth > 0 ? `${'  '.repeat(depth)}• ` : '';

  for (const child of listNode.children) {
    if (child.kind !== 'element') {
      continue;
    }
    if (child.tag === 'li') {
      const ownTextParts: string[] = [];
      const nestedLists: HtmlElementNode[] = [];

      for (const liChild of child.children) {
        if (liChild.kind === 'element' && (liChild.tag === 'ul' || liChild.tag === 'ol')) {
          nestedLists.push(liChild);
        } else {
          ownTextParts.push(collectPlainText([liChild]));
        }
      }

      const combined = ownTextParts.filter(Boolean).join(' ').trim();
      if (combined) {
        items.push(`${prefix}${combined}`);
      }
      for (const nested of nestedLists) {
        items.push(...extractListItems(nested, depth + 1));
      }
    } else if (child.tag === 'ul' || child.tag === 'ol') {
      items.push(...extractListItems(child, depth + 1));
    }
  }

  return items;
}

function extractTableBlock(tableNode: HtmlElementNode): RichBlock | null {
  const headers: string[] = [];
  const rows: string[][] = [];

  const visitRows = (nodes: HtmlNode[], inHead: boolean) => {
    for (const node of nodes) {
      if (node.kind !== 'element') {
        continue;
      }
      if (node.tag === 'thead') {
        visitRows(node.children, true);
      } else if (node.tag === 'tbody' || node.tag === 'tfoot') {
        visitRows(node.children, false);
      } else if (node.tag === 'tr') {
        const cells: string[] = [];
        let allTh = true;
        for (const cell of node.children) {
          if (cell.kind === 'element' && (cell.tag === 'th' || cell.tag === 'td')) {
            if (cell.tag !== 'th') {
              allTh = false;
            }
            cells.push(collectPlainText(cell.children));
          }
        }
        if (cells.length > 0 && cells.some((c) => c.length > 0)) {
          if ((inHead || (allTh && headers.length === 0 && rows.length === 0)) && headers.length === 0) {
            headers.push(...cells);
          } else {
            rows.push(cells);
          }
        }
      }
    }
  };

  visitRows(tableNode.children, false);

  if (headers.length === 0 && rows.length === 0) {
    return null;
  }
  return { type: 'table', headers, rows };
}

function extractBlocksFromNodes(nodes: HtmlNode[], out: RichBlock[]): void {
  let inlineBuffer = '';

  const flushInline = () => {
    const text = normalizeInlineText(inlineBuffer);
    inlineBuffer = '';
    if (text) {
      out.push({ type: 'paragraph', text });
    }
  };

  const processNode = (node: HtmlNode) => {
    if (node.kind === 'text') {
      inlineBuffer += node.value;
      return;
    }

    const { tag, attrs, children } = node;

    if (tag === 'br') {
      inlineBuffer += '\n';
      return;
    }

    if (tag === 'hr') {
      flushInline();
      out.push({ type: 'divider' });
      return;
    }

    if (tag === 'img') {
      flushInline();
      const imgBlock = makeSafeImageBlock(attrs);
      if (imgBlock) {
        out.push(imgBlock);
      }
      return;
    }

    if (HEADING_TAGS.has(tag)) {
      flushInline();
      const level = Number.parseInt(tag.slice(1), 10) as 1 | 2 | 3 | 4 | 5 | 6;
      const text = collectPlainText(children);
      if (text) {
        out.push({ type: 'heading', level, text });
      }
      return;
    }

    if (tag === 'pre') {
      flushInline();
      const text = collectPlainText(children, true);
      if (text) {
        out.push({ type: 'code', text });
      }
      return;
    }

    if (tag === 'blockquote') {
      flushInline();
      const text = collectPlainText(children);
      if (text) {
        out.push({ type: 'blockquote', text });
      }
      // Also surface any embedded images inside a blockquote
      const visitImages = (list: HtmlNode[]) => {
        for (const child of list) {
          if (child.kind === 'element') {
            if (child.tag === 'img') {
              const imgBlock = makeSafeImageBlock(child.attrs);
              if (imgBlock) {
                out.push(imgBlock);
              }
            } else {
              visitImages(child.children);
            }
          }
        }
      };
      visitImages(children);
      return;
    }

    if (tag === 'ul' || tag === 'ol') {
      flushInline();
      const items = extractListItems(node);
      if (items.length > 0) {
        out.push({ type: 'list', ordered: tag === 'ol', items });
      }
      return;
    }

    if (tag === 'figure') {
      flushInline();
      let caption = '';
      for (const child of children) {
        if (child.kind === 'element' && child.tag === 'figcaption') {
          caption = collectPlainText(child.children);
        }
      }
      let emittedImage = false;
      const visitFigure = (list: HtmlNode[]) => {
        for (const child of list) {
          if (child.kind === 'element') {
            if (child.tag === 'figcaption') {
              continue;
            }
            if (child.tag === 'img') {
              const imgBlock = makeSafeImageBlock(child.attrs, caption);
              if (imgBlock) {
                out.push(imgBlock);
                emittedImage = true;
              }
            } else {
              visitFigure(child.children);
            }
          }
        }
      };
      visitFigure(children);
      if (!emittedImage && caption) {
        out.push({ type: 'paragraph', text: caption });
      }
      return;
    }

    if (tag === 'table') {
      flushInline();
      const tableBlock = extractTableBlock(node);
      if (tableBlock) {
        out.push(tableBlock);
      }
      return;
    }

    if (tag === 'p' || CONTAINER_TAGS.has(tag)) {
      flushInline();
      extractBlocksFromNodes(children, out);
      return;
    }

    // Inline elements (strong, em, span, a, code, etc.): process children transparently
    for (const child of children) {
      processNode(child);
    }
  };

  for (const node of nodes) {
    processNode(node);
  }
  flushInline();
}

export function parseHtmlBlocks(html: string): RichBlock[] {
  if (!html || !html.trim()) {
    return [];
  }

  const trimmed = html.trim();

  // Plain text without any HTML tags
  if (!/<[a-z!/]/i.test(trimmed)) {
    return trimmed
      .replace(/\r\n/g, '\n')
      .split(/\n{2,}/)
      .map((chunk) => decodeHtmlEntities(chunk).trim())
      .filter((chunk) => chunk.length > 0)
      .map((text) => ({ type: 'paragraph' as const, text }));
  }

  const tokens = tokenizeHtml(trimmed);
  const tree = buildHtmlTree(tokens);
  const blocks: RichBlock[] = [];
  extractBlocksFromNodes(tree, blocks);
  return blocks;
}

interface RichImageBlockProps {
  src: string;
  alt?: string;
}

function RichImageBlock({ src, alt }: RichImageBlockProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (failed) {
    return (
      <view className="rich-image-wrap">
        <view className="rich-image-fallback">
          <text className="rich-image-fallback-icon">🖼</text>
          {!!alt && <text className="rich-image-caption">{alt}</text>}
        </view>
      </view>
    );
  }

  return (
    <view className="rich-image-wrap">
      <image
        className="rich-image"
        src={src}
        mode="aspectFit"
        binderror={() => setFailed(true)}
      />
      {!!alt && <text className="rich-image-caption">{alt}</text>}
    </view>
  );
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
            return <RichImageBlock key={`img-${index}`} src={block.src} alt={block.alt} />;

          case 'table':
            return (
              <view key={`tbl-${index}`} className="rich-table">
                {block.headers.length > 0 && (
                  <view className="rich-table-row rich-table-row--head">
                    {block.headers.map((cell, cellIdx) => (
                      <text key={`th-${index}-${cellIdx}`} className="rich-table-cell rich-table-cell--head">
                        {cell}
                      </text>
                    ))}
                  </view>
                )}
                {block.rows.map((row, rowIdx) => (
                  <view key={`tr-${index}-${rowIdx}`} className="rich-table-row">
                    {row.map((cell, cellIdx) => (
                      <text key={`td-${index}-${rowIdx}-${cellIdx}`} className="rich-table-cell">
                        {cell}
                      </text>
                    ))}
                  </view>
                ))}
              </view>
            );

          case 'divider':
            return <view key={`hr-${index}`} className="rich-divider" />;
        }
      })}
    </view>
  );
}
