import { resolveMediaUrl } from '../../api/client';
import { decodeHtmlEntities, isSafeExternalHttpsUrl } from './entitiesAndUrls';
import { HEADING_TAGS } from './types';
import type {
  HtmlElementNode,
  HtmlNode,
  InlineFormatContext,
  InlineRun,
  RichBlock,
} from './types';

export function normalizeInlineText(raw: string, preserveWhitespace = false): string {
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

export function collectPlainText(nodes: HtmlNode[], preserveWhitespace = false): string {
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

function sameRunFormat(a: InlineRun, b: InlineRun): boolean {
  return (
    Boolean(a.bold) === Boolean(b.bold) &&
    Boolean(a.italic) === Boolean(b.italic) &&
    Boolean(a.code) === Boolean(b.code) &&
    (a.href ?? '') === (b.href ?? '')
  );
}

export function normalizeInlineRuns(rawRuns: InlineRun[]): InlineRun[] {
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

export function runsToPlainText(runs: InlineRun[]): string {
  return runs.map((run) => run.text).join('');
}

export function collectInlineRuns(nodes: HtmlNode[], ctx: InlineFormatContext = {}): InlineRun[] {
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

export function makeSafeImageBlock(
  attrs: Record<string, string>,
  fallbackAlt?: string,
): RichBlock | null {
  const safeSrc = resolveMediaUrl(attrs.src);
  if (!safeSrc) {
    return null;
  }
  const alt = (attrs.alt || fallbackAlt || '').trim();
  return alt ? { type: 'image', src: safeSrc, alt } : { type: 'image', src: safeSrc };
}

export function extractVideoEmbedUrl(videoNode: HtmlElementNode): string | null {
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

export function extractListItems(listNode: HtmlElementNode, depth = 0): string[] {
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

export function extractRichListItems(listNode: HtmlElementNode, depth = 0): InlineRun[][] {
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

export function extractTableBlock(
  tableNode: HtmlElementNode,
): { type: 'table'; headers: string[]; rows: string[][] } | null {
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
          if (
            (inHead || (allTh && headers.length === 0 && rows.length === 0)) &&
            headers.length === 0
          ) {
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
