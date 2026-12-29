import { decodeHtmlEntities, isSafeExternalHttpsUrl } from './entitiesAndUrls';
import {
  NESTED_STRIPPED_TAGS,
  RAW_STRIPPED_TAGS,
  VOID_STRIPPED_TAGS,
  VOID_TAGS,
} from './types';
import type { HtmlElementNode, HtmlNode, HtmlToken } from './types';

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

function parseAttributes(rawAttrSlice: string): {
  attrs: Record<string, string>;
  selfClosing: boolean;
} {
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

export function tokenizeHtml(input: string, captureEmbeds = false): HtmlToken[] {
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
        // Unclosed opening tag: if it is a dangerous tag, drop everything to EOF
        if (
          RAW_STRIPPED_TAGS.has(tag) ||
          NESTED_STRIPPED_TAGS.has(tag) ||
          VOID_STRIPPED_TAGS.has(tag)
        ) {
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

export function buildHtmlTree(tokens: HtmlToken[]): HtmlNode[] {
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
