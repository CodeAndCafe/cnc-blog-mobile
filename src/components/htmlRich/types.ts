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

export type HtmlToken =
  | { kind: 'text'; value: string }
  | { kind: 'open'; tag: string; attrs: Record<string, string>; selfClosing: boolean }
  | { kind: 'close'; tag: string };

export interface HtmlElementNode {
  kind: 'element';
  tag: string;
  attrs: Record<string, string>;
  children: HtmlNode[];
}

export interface HtmlTextNode {
  kind: 'text';
  value: string;
}

export type HtmlNode = HtmlElementNode | HtmlTextNode;

export interface InlineFormatContext {
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
  href?: string;
}

export const RAW_STRIPPED_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'noscript',
  'textarea',
  'xmp',
]);

export const NESTED_STRIPPED_TAGS = new Set(['svg', 'object', 'template', 'math']);

export const VOID_STRIPPED_TAGS = new Set(['embed', 'param', 'source', 'track']);

export const VOID_TAGS = new Set([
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

export const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

export const CONTAINER_TAGS = new Set([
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
