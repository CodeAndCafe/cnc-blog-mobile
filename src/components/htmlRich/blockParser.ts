import { decodeHtmlEntities, extractEmbedLabel, isSafeExternalHttpsUrl } from './entitiesAndUrls';
import {
  collectInlineRuns,
  collectPlainText,
  extractListItems,
  extractRichListItems,
  extractTableBlock,
  extractVideoEmbedUrl,
  makeSafeImageBlock,
  normalizeInlineRuns,
  normalizeInlineText,
  runsToPlainText,
} from './inlineRuns';
import { buildHtmlTree, tokenizeHtml } from './tokenizer';
import { CONTAINER_TAGS, HEADING_TAGS } from './types';
import type {
  HtmlNode,
  InlineFormatContext,
  InlineRun,
  RichBlock,
  RichRenderBlock,
} from './types';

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
