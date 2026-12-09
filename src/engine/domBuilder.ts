import type { HtmlToken, ParsNode } from './types.ts';

const VOID_ELEMENTS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

const P_CLOSERS = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'div',
  'dl',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'main',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'ul',
]);

export interface DomBuildOutput {
  document: ParsNode;
  nodeCount: number;
  elementCount: number;
  maxDepth: number;
  inlineStyles: string[];
  baseHref: string;
  domBuildMs: number;
}

export function buildDomTree(tokens: HtmlToken[]): DomBuildOutput {
  const start = performance.now();
  let nextId = 1;
  let nodeCount = 1;
  let elementCount = 0;
  let maxDepth = 0;
  const inlineStyles: string[] = [];
  let baseHref = '';

  const root: ParsNode = {
    id: nextId++,
    nodeType: 'document',
    tagName: '#document',
    attrs: {},
    textContent: '',
    children: [],
    parentId: null,
    depth: 0,
  };

  const stack: ParsNode[] = [root];

  const currentParent = () => stack[stack.length - 1];

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];

    if (token.type === 'doctype') {
      continue;
    }

    if (token.type === 'comment') {
      const parent = currentParent();
      const depth = parent.depth + 1;
      if (depth > maxDepth) maxDepth = depth;
      const commentNode: ParsNode = {
        id: nextId++,
        nodeType: 'comment',
        tagName: '#comment',
        attrs: {},
        textContent: token.data,
        children: [],
        parentId: parent.id,
        depth,
      };
      parent.children.push(commentNode);
      nodeCount++;
      continue;
    }

    if (token.type === 'text') {
      const parent = currentParent();
      if (parent.tagName === 'style') {
        inlineStyles.push(token.data);
      }
      // Coalesce adjacent text nodes
      const lastChild = parent.children[parent.children.length - 1];
      if (lastChild && lastChild.nodeType === 'text') {
        lastChild.textContent += token.data;
        continue;
      }
      // Skip pure whitespace directly under #document
      if (parent.nodeType === 'document' && !token.data.trim()) {
        continue;
      }
      const depth = parent.depth + 1;
      if (depth > maxDepth) maxDepth = depth;
      const textNode: ParsNode = {
        id: nextId++,
        nodeType: 'text',
        tagName: '#text',
        attrs: {},
        textContent: token.data,
        children: [],
        parentId: parent.id,
        depth,
      };
      parent.children.push(textNode);
      nodeCount++;
      continue;
    }

    if (token.type === 'startTag') {
      const tag = token.tagName;
      if (tag === 'base' && token.attrs.href && !baseHref) {
        baseHref = token.attrs.href;
      }

      // Implicit closing rules per HTML5 tree construction
      if (P_CLOSERS.has(tag) && currentParent().tagName === 'p') {
        stack.pop();
      }
      if (tag === 'li' && currentParent().tagName === 'li') {
        stack.pop();
      }
      if (tag === 'option' && currentParent().tagName === 'option') {
        stack.pop();
      }
      if (tag === 'optgroup' && (currentParent().tagName === 'option' || currentParent().tagName === 'optgroup')) {
        while (stack.length > 1 && ['option', 'optgroup'].includes(currentParent().tagName)) {
          stack.pop();
        }
      }
      if ((tag === 'dt' || tag === 'dd') && (currentParent().tagName === 'dt' || currentParent().tagName === 'dd')) {
        stack.pop();
      }
      if ((tag === 'td' || tag === 'th') && (currentParent().tagName === 'td' || currentParent().tagName === 'th')) {
        stack.pop();
      }
      if (tag === 'tr' && (currentParent().tagName === 'td' || currentParent().tagName === 'th' || currentParent().tagName === 'tr')) {
        while (stack.length > 1 && ['td', 'th', 'tr'].includes(currentParent().tagName)) {
          stack.pop();
        }
      }
      if (
        (tag === 'thead' || tag === 'tbody' || tag === 'tfoot') &&
        ['td', 'th', 'tr', 'thead', 'tbody', 'tfoot'].includes(currentParent().tagName)
      ) {
        while (
          stack.length > 1 &&
          ['td', 'th', 'tr', 'thead', 'tbody', 'tfoot'].includes(currentParent().tagName)
        ) {
          stack.pop();
        }
      }

      const parent = currentParent();
      const depth = parent.depth + 1;
      if (depth > maxDepth) maxDepth = depth;

      const element: ParsNode = {
        id: nextId++,
        nodeType: 'element',
        tagName: tag,
        attrs: token.attrs,
        textContent: '',
        children: [],
        parentId: parent.id,
        depth,
      };

      parent.children.push(element);
      nodeCount++;
      elementCount++;

      if (!token.selfClosing && !VOID_ELEMENTS.has(tag)) {
        stack.push(element);
      }
      continue;
    }

    if (token.type === 'endTag') {
      const tag = token.tagName;
      if (VOID_ELEMENTS.has(tag)) continue;

      for (let s = stack.length - 1; s >= 1; s--) {
        if (stack[s].tagName === tag) {
          stack.length = s;
          break;
        }
      }
    }
  }

  const domBuildMs = Number((performance.now() - start).toFixed(3));
  return {
    document: root,
    nodeCount,
    elementCount,
    maxDepth,
    inlineStyles,
    baseHref,
    domBuildMs,
  };
}
