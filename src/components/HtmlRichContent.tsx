import { useEffect, useState } from '@lynx-js/react';

import { resolveMediaUrl } from '../api/client';
import { useOptionalApp } from '../store/AppContext';
import { getMobileArticleImageSources } from '../utils/imageOpt';
import { NavIcon } from './NavIcons';
import './HtmlRichContent.scss';

export interface InlineRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
  href?: string;
}

export type RichBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'blockquote'; text: string }
  | { type: 'code'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'image'; src: string; alt?: string }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'divider' };

export type RichRenderBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; text: string; runs: InlineRun[] }
  | { type: 'paragraph'; text: string; runs: InlineRun[] }
  | { type: 'blockquote'; text: string; runs: InlineRun[] }
  | { type: 'code'; text: string }
  | { type: 'list'; ordered: boolean; items: InlineRun[][] }
  | { type: 'image'; src: string; alt?: string }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'embed'; kind: 'iframe' | 'video'; url: string; label: string }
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

function isSafeExternalHttpsUrl(raw?: string): string | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed || /[\u0000-\u001F\u007F]/.test(trimmed)) {
    return null;
  }
  if (!/^https:\/\//i.test(trimmed)) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || !parsed.hostname) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function extractEmbedLabel(url: string, title?: string): string {
  const cleanTitle = (title ?? '').trim();
  if (cleanTitle) {
    return cleanTitle;
  }
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./i, '') || url;
  } catch {
    return url;
  }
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

function tokenizeHtml(input: string, captureEmbeds = false): HtmlToken[] {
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
        const allowSourceClose = captureEmbeds && tag === 'source';
        if (
          allowSourceClose ||
          (!RAW_STRIPPED_TAGS.has(tag) &&
            !NESTED_STRIPPED_TAGS.has(tag) &&
            !VOID_STRIPPED_TAGS.has(tag))
        ) {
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
        if (captureEmbeds && tag === 'source') {
          tokens.push({ kind: 'open', tag, attrs, selfClosing: true });
        }
        i = afterTag;
        textStart = i;
        continue;
      }

      if (RAW_STRIPPED_TAGS.has(tag)) {
        if (captureEmbeds && tag === 'iframe') {
          const safeSrc = isSafeExternalHttpsUrl(attrs.src);
          if (safeSrc) {
            tokens.push({
              kind: 'open',
              tag: 'iframe',
              attrs: { src: safeSrc, title: attrs.title ?? '' },
              selfClosing: true,
            });
          }
        }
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

interface InlineFormatContext {
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
  href?: string;
}

function sameRunFormat(a: InlineRun, b: InlineRun): boolean {
  return (
    Boolean(a.bold) === Boolean(b.bold) &&
    Boolean(a.italic) === Boolean(b.italic) &&
    Boolean(a.code) === Boolean(b.code) &&
    (a.href ?? '') === (b.href ?? '')
  );
}

function normalizeInlineRuns(rawRuns: InlineRun[]): InlineRun[] {
  const cleaned: InlineRun[] = [];

  for (const run of rawRuns) {
    const decoded = decodeHtmlEntities(run.text)
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]+/g, ' ')
      .replace(/[ \t]*\n[ \t]*/g, '\n');

    if (!decoded) {
      continue;
    }

    let text = decoded;
    const prev = cleaned[cleaned.length - 1];
    if (prev && (prev.text.endsWith(' ') || prev.text.endsWith('\n')) && text.startsWith(' ')) {
      text = text.slice(1);
    }
    if (!text) {
      continue;
    }

    const nextRun: InlineRun = {
      text,
      ...(run.bold ? { bold: true } : {}),
      ...(run.italic ? { italic: true } : {}),
      ...(run.code ? { code: true } : {}),
      ...(run.href ? { href: run.href } : {}),
    };

    if (prev && sameRunFormat(prev, nextRun)) {
      prev.text += nextRun.text;
    } else {
      cleaned.push(nextRun);
    }
  }

  // Trim leading whitespace/newlines
  while (cleaned.length > 0) {
    const trimmedStart = cleaned[0].text.replace(/^[ \t\n]+/, '');
    if (!trimmedStart) {
      cleaned.shift();
    } else {
      cleaned[0].text = trimmedStart;
      break;
    }
  }

  // Trim trailing whitespace/newlines
  while (cleaned.length > 0) {
    const lastIdx = cleaned.length - 1;
    const trimmedEnd = cleaned[lastIdx].text.replace(/[ \t\n]+$/, '');
    if (!trimmedEnd) {
      cleaned.pop();
    } else {
      cleaned[lastIdx].text = trimmedEnd;
      break;
    }
  }

  return cleaned;
}

function runsToPlainText(runs: InlineRun[]): string {
  return runs.map((run) => run.text).join('');
}

function collectInlineRuns(nodes: HtmlNode[], ctx: InlineFormatContext = {}): InlineRun[] {
  const raw: InlineRun[] = [];

  const pushText = (value: string, format: InlineFormatContext) => {
    if (!value) {
      return;
    }
    raw.push({
      text: value,
      ...(format.bold ? { bold: true } : {}),
      ...(format.italic ? { italic: true } : {}),
      ...(format.code ? { code: true } : {}),
      ...(format.href ? { href: format.href } : {}),
    });
  };

  const walk = (list: HtmlNode[], format: InlineFormatContext) => {
    for (const node of list) {
      if (node.kind === 'text') {
        pushText(node.value, format);
        continue;
      }

      const { tag, attrs, children } = node;
      if (tag === 'br') {
        pushText('\n', format);
      } else if (tag === 'strong' || tag === 'b') {
        walk(children, { ...format, bold: true });
      } else if (tag === 'em' || tag === 'i') {
        walk(children, { ...format, italic: true });
      } else if (tag === 'code' || tag === 'kbd' || tag === 'samp') {
        walk(children, { ...format, code: true });
      } else if (tag === 'a') {
        const safeHref = isSafeExternalHttpsUrl(attrs.href);
        walk(children, safeHref ? { ...format, href: safeHref } : format);
      } else if (
        tag === 'p' ||
        tag === 'div' ||
        tag === 'li' ||
        tag === 'tr' ||
        HEADING_TAGS.has(tag)
      ) {
        if (raw.length > 0 && !raw[raw.length - 1].text.endsWith('\n')) {
          pushText('\n', format);
        }
        walk(children, format);
        if (raw.length > 0 && !raw[raw.length - 1].text.endsWith('\n')) {
          pushText('\n', format);
        }
      } else if (tag !== 'img' && tag !== 'iframe' && tag !== 'video') {
        walk(children, format);
      }
    }
  };

  walk(nodes, ctx);
  return normalizeInlineRuns(raw);
}

function makeSafeImageBlock(attrs: Record<string, string>, fallbackAlt?: string): RichBlock | null {
  const safeSrc = resolveMediaUrl(attrs.src);
  if (!safeSrc) {
    return null;
  }
  const alt = (attrs.alt || fallbackAlt || '').trim();
  return alt ? { type: 'image', src: safeSrc, alt } : { type: 'image', src: safeSrc };
}

function extractVideoEmbedUrl(videoNode: HtmlElementNode): string | null {
  const direct = isSafeExternalHttpsUrl(videoNode.attrs.src);
  if (direct) {
    return direct;
  }
  for (const child of videoNode.children) {
    if (child.kind === 'element' && child.tag === 'source') {
      const candidate = isSafeExternalHttpsUrl(child.attrs.src);
      if (candidate) {
        return candidate;
      }
    }
  }
  return null;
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

function extractRichListItems(listNode: HtmlElementNode, depth = 0): InlineRun[][] {
  const items: InlineRun[][] = [];
  const prefix = depth > 0 ? `${'  '.repeat(depth)}• ` : '';

  for (const child of listNode.children) {
    if (child.kind !== 'element') {
      continue;
    }
    if (child.tag === 'li') {
      const ownNodes: HtmlNode[] = [];
      const nestedLists: HtmlElementNode[] = [];

      for (const liChild of child.children) {
        if (liChild.kind === 'element' && (liChild.tag === 'ul' || liChild.tag === 'ol')) {
          nestedLists.push(liChild);
        } else {
          ownNodes.push(liChild);
        }
      }

      const runs = collectInlineRuns(ownNodes);
      if (runs.length > 0) {
        if (prefix) {
          items.push([{ text: prefix }, ...runs]);
        } else {
          items.push(runs);
        }
      }
      for (const nested of nestedLists) {
        items.push(...extractRichListItems(nested, depth + 1));
      }
    } else if (child.tag === 'ul' || child.tag === 'ol') {
      items.push(...extractRichListItems(child, depth + 1));
    }
  }

  return items;
}

function extractTableBlock(tableNode: HtmlElementNode): { type: 'table'; headers: string[]; rows: string[][] } | null {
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

function extractRichBlocksFromNodes(
  nodes: HtmlNode[],
  out: RichRenderBlock[],
  activeFormat: InlineFormatContext = {},
): void {
  let inlineRunsBuffer: InlineRun[] = [];

  const flushInline = () => {
    const runs = normalizeInlineRuns(inlineRunsBuffer);
    inlineRunsBuffer = [];
    if (runs.length > 0) {
      out.push({ type: 'paragraph', text: runsToPlainText(runs), runs });
    }
  };

  const pushInlineText = (text: string, format: InlineFormatContext) => {
    inlineRunsBuffer.push({
      text,
      ...(format.bold ? { bold: true } : {}),
      ...(format.italic ? { italic: true } : {}),
      ...(format.code ? { code: true } : {}),
      ...(format.href ? { href: format.href } : {}),
    });
  };

  const processNode = (node: HtmlNode, format: InlineFormatContext) => {
    if (node.kind === 'text') {
      pushInlineText(node.value, format);
      return;
    }

    const { tag, attrs, children } = node;

    if (tag === 'br') {
      pushInlineText('\n', format);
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
      if (imgBlock && imgBlock.type === 'image') {
        out.push(imgBlock);
      }
      return;
    }

    if (tag === 'iframe') {
      flushInline();
      const safeUrl = isSafeExternalHttpsUrl(attrs.src);
      if (safeUrl) {
        out.push({
          type: 'embed',
          kind: 'iframe',
          url: safeUrl,
          label: extractEmbedLabel(safeUrl, attrs.title),
        });
      }
      return;
    }

    if (tag === 'video') {
      flushInline();
      const safeUrl = extractVideoEmbedUrl(node);
      if (safeUrl) {
        out.push({
          type: 'embed',
          kind: 'video',
          url: safeUrl,
          label: extractEmbedLabel(safeUrl, attrs.title),
        });
      }
      return;
    }

    if (HEADING_TAGS.has(tag)) {
      flushInline();
      const level = Number.parseInt(tag.slice(1), 10) as 1 | 2 | 3 | 4 | 5 | 6;
      const runs = collectInlineRuns(children);
      if (runs.length > 0) {
        out.push({ type: 'heading', level, text: runsToPlainText(runs), runs });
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
      const runs = collectInlineRuns(children);
      if (runs.length > 0) {
        out.push({ type: 'blockquote', text: runsToPlainText(runs), runs });
      }
      const visitImages = (list: HtmlNode[]) => {
        for (const child of list) {
          if (child.kind === 'element') {
            if (child.tag === 'img') {
              const imgBlock = makeSafeImageBlock(child.attrs);
              if (imgBlock && imgBlock.type === 'image') {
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
      const items = extractRichListItems(node);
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
      let emittedMedia = false;
      const visitFigure = (list: HtmlNode[]) => {
        for (const child of list) {
          if (child.kind === 'element') {
            if (child.tag === 'figcaption') {
              continue;
            }
            if (child.tag === 'img') {
              const imgBlock = makeSafeImageBlock(child.attrs, caption);
              if (imgBlock && imgBlock.type === 'image') {
                out.push(imgBlock);
                emittedMedia = true;
              }
            } else if (child.tag === 'iframe') {
              const safeUrl = isSafeExternalHttpsUrl(child.attrs.src);
              if (safeUrl) {
                out.push({
                  type: 'embed',
                  kind: 'iframe',
                  url: safeUrl,
                  label: extractEmbedLabel(safeUrl, caption || child.attrs.title),
                });
                emittedMedia = true;
              }
            } else if (child.tag === 'video') {
              const safeUrl = extractVideoEmbedUrl(child);
              if (safeUrl) {
                out.push({
                  type: 'embed',
                  kind: 'video',
                  url: safeUrl,
                  label: extractEmbedLabel(safeUrl, caption || child.attrs.title),
                });
                emittedMedia = true;
              }
            } else {
              visitFigure(child.children);
            }
          }
        }
      };
      visitFigure(children);
      if (!emittedMedia && caption) {
        out.push({ type: 'paragraph', text: caption, runs: [{ text: caption }] });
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
      extractRichBlocksFromNodes(children, out, {});
      return;
    }

    // Inline formatting tags: propagate formatting context while still flushing block/img children
    let nextFormat: InlineFormatContext = format;
    if (tag === 'strong' || tag === 'b') {
      nextFormat = { ...format, bold: true };
    } else if (tag === 'em' || tag === 'i') {
      nextFormat = { ...format, italic: true };
    } else if (tag === 'code' || tag === 'kbd' || tag === 'samp') {
      nextFormat = { ...format, code: true };
    } else if (tag === 'a') {
      const safeHref = isSafeExternalHttpsUrl(attrs.href);
      if (safeHref) {
        nextFormat = { ...format, href: safeHref };
      }
    }

    for (const child of children) {
      processNode(child, nextFormat);
    }
  };

  for (const node of nodes) {
    processNode(node, activeFormat);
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

  const tokens = tokenizeHtml(trimmed, false);
  const tree = buildHtmlTree(tokens);
  const blocks: RichBlock[] = [];
  extractBlocksFromNodes(tree, blocks);
  return blocks;
}

export function parseRichHtmlBlocks(html: string): RichRenderBlock[] {
  if (!html || !html.trim()) {
    return [];
  }

  const trimmed = html.trim();

  if (!/<[a-z!/]/i.test(trimmed)) {
    return trimmed
      .replace(/\r\n/g, '\n')
      .split(/\n{2,}/)
      .map((chunk) => decodeHtmlEntities(chunk).trim())
      .filter((chunk) => chunk.length > 0)
      .map((text) => ({ type: 'paragraph' as const, text, runs: [{ text }] }));
  }

  const tokens = tokenizeHtml(trimmed, true);
  const tree = buildHtmlTree(tokens);
  const blocks: RichRenderBlock[] = [];
  extractRichBlocksFromNodes(tree, blocks);
  return blocks;
}

function renderInlineRuns(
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

interface RichImageBlockProps {
  src: string;
  alt?: string;
  mutedIconColor: string;
  optimizeImages?: boolean;
}

function RichImageBlock({ src, alt, mutedIconColor, optimizeImages }: RichImageBlockProps) {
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
          bindload={() => setLoaded(true)}
          binderror={() => {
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

export interface HtmlRichContentProps {
  html: string;
  emptyText?: string;
  optimizeImages?: boolean;
}

export function HtmlRichContent({ html, emptyText, optimizeImages }: HtmlRichContentProps) {
  const app = useOptionalApp();
  const accentIconColor = 'var(--accent-ink)';
  const mutedIconColor = 'var(--color-05)';

  const handleOpenExternalUrl = (url: string) => {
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
                {renderInlineRuns(block.runs, 'rich-paragraph', `p-${index}`, handleOpenExternalUrl)}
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
                bindtap={() => handleOpenExternalUrl(block.url)}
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
