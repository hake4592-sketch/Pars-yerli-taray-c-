import type {
  ComputedStyle,
  CssDeclaration,
  CssRule,
  MatchedRuleTrace,
  ParsNode,
} from './types.ts';

const UA_DEFAULT_CSS = `
html, body { display: block; color: #0f172a; font-size: 16px; line-height: 1.6; }
head, script, style, meta, link, title, noscript, template, dialog, [hidden], .sr-only, .visually-hidden, .screen-reader-text { display: none; }
div, section, article, main, header, footer, nav, aside, figure, figcaption, form, fieldset, details, summary, dl, dt, dd { display: block; }
h1 { display: block; font-size: 30px; font-weight: 700; margin-top: 16px; margin-bottom: 12px; line-height: 1.25; }
h2 { display: block; font-size: 24px; font-weight: 700; margin-top: 20px; margin-bottom: 10px; line-height: 1.3; }
h3 { display: block; font-size: 19px; font-weight: 600; margin-top: 16px; margin-bottom: 8px; line-height: 1.35; }
h4, h5, h6 { display: block; font-size: 16px; font-weight: 600; margin-top: 12px; margin-bottom: 6px; }
p { display: block; margin-top: 8px; margin-bottom: 12px; }
ul, ol { display: block; margin-top: 8px; margin-bottom: 12px; padding-left: 24px; }
li { display: list-item; margin-bottom: 4px; }
a { display: inline; color: #1d4ed8; text-decoration: underline; }
strong, b { display: inline; font-weight: 700; }
em, i { display: inline; font-style: italic; }
code, pre, kbd { font-family: monospace; }
pre { display: block; background-color: #f1f5f9; padding-top: 12px; padding-right: 14px; padding-bottom: 12px; padding-left: 14px; border-radius: 6px; margin-top: 10px; margin-bottom: 14px; }
blockquote { display: block; background-color: #f8fafc; padding-top: 10px; padding-right: 14px; padding-bottom: 10px; padding-left: 14px; border-color: #cbd5e1; border-width: 1px; border-radius: 6px; margin-top: 10px; margin-bottom: 12px; }
figure { display: block; margin-top: 12px; margin-bottom: 12px; }
figcaption { display: block; font-size: 13px; color: #475569; margin-top: 4px; }
table { display: table; margin-top: 12px; margin-bottom: 14px; }
tr { display: table-row; }
td, th { display: table-cell; padding-top: 6px; padding-right: 10px; padding-bottom: 6px; padding-left: 10px; border-color: #e2e8f0; border-width: 1px; }
th { font-weight: 600; background-color: #f8fafc; text-align: left; }
img { display: inline-block; }
hr { display: block; margin-top: 16px; margin-bottom: 16px; border-color: #e2e8f0; border-width: 1px; }
`;

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function splitDeclarationsSafe(block: string): string[] {
  const parts: string[] = [];
  let current = '';
  let parenDepth = 0;
  let quote: string | null = null;
  for (let i = 0; i < block.length; i++) {
    const ch = block[i];
    if (quote) {
      current += ch;
      if (ch === quote && block[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') parenDepth++;
    else if (ch === ')' && parenDepth > 0) parenDepth--;
    if (ch === ';' && parenDepth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current);
  return parts;
}

export function parseDeclarations(block: string): CssDeclaration[] {
  const declarations: CssDeclaration[] = [];
  const parts = splitDeclarationsSafe(block);
  for (let i = 0; i < parts.length; i++) {
    const raw = parts[i].trim();
    if (!raw) continue;
    const colon = raw.indexOf(':');
    if (colon === -1) continue;
    const property = raw.slice(0, colon).trim();
    const propLower = property.startsWith('--') ? property : property.toLowerCase();
    let value = raw.slice(colon + 1).trim();
    if (!propLower || !value) continue;

    let important = false;
    if (/!important\s*$/i.test(value)) {
      important = true;
      value = value.replace(/!important\s*$/i, '').trim();
    }

    if (propLower === 'padding' || propLower === 'margin') {
      const nums = value.split(/\s+/);
      const top = nums[0] ?? '0px';
      const right = nums[1] ?? top;
      const bottom = nums[2] ?? top;
      const left = nums[3] ?? right;
      declarations.push(
        { property: `${propLower}-top`, value: top, important },
        { property: `${propLower}-right`, value: right, important },
        { property: `${propLower}-bottom`, value: bottom, important },
        { property: `${propLower}-left`, value: left, important },
      );
      continue;
    }

    if (propLower === 'padding-inline' || propLower === 'margin-inline') {
      const base = propLower.startsWith('padding') ? 'padding' : 'margin';
      const nums = value.split(/\s+/);
      const startV = nums[0] ?? '0px';
      const endV = nums[1] ?? startV;
      declarations.push(
        { property: `${base}-left`, value: startV, important },
        { property: `${base}-right`, value: endV, important },
      );
      continue;
    }

    if (propLower === 'padding-block' || propLower === 'margin-block') {
      const base = propLower.startsWith('padding') ? 'padding' : 'margin';
      const nums = value.split(/\s+/);
      const startV = nums[0] ?? '0px';
      const endV = nums[1] ?? startV;
      declarations.push(
        { property: `${base}-top`, value: startV, important },
        { property: `${base}-bottom`, value: endV, important },
      );
      continue;
    }

    if (
      propLower === 'border' ||
      propLower === 'border-top' ||
      propLower === 'border-right' ||
      propLower === 'border-bottom' ||
      propLower === 'border-left'
    ) {
      if (value === 'none' || value === '0') {
        declarations.push({ property: 'border-width', value: '0px', important });
        continue;
      }
      const widthMatch = value.match(/(\d+(?:\.\d+)?px)/);
      const colorMatch = value.match(/(#[0-9a-fA-F]{3,8}|rgba?\([^)]+\)|var\([^)]+\)|[a-zA-Z]+)$/);
      if (widthMatch) declarations.push({ property: 'border-width', value: widthMatch[1], important });
      if (colorMatch && !['solid', 'dashed', 'dotted', 'double', 'none'].includes(colorMatch[1])) {
        declarations.push({ property: 'border-color', value: colorMatch[1], important });
      }
      continue;
    }

    if (propLower === 'background') {
      const colorMatch = value.match(/(#[0-9a-fA-F]{3,8}|rgba?\([^)]+\)|var\([^)]+\)|[a-zA-Z]+)$/);
      if (colorMatch && !value.includes('url(') && !value.includes('gradient(')) {
        declarations.push({ property: 'background-color', value: colorMatch[1], important });
      }
      continue;
    }

    declarations.push({ property: propLower, value, important });
  }
  return declarations;
}

export function computeSpecificity(selector: string): [number, number, number] {
  let ids = 0;
  let classes = 0;
  let tags = 0;
  const cleaned = selector
    .replace(/\[[^\]]*\]/g, () => {
      classes++;
      return '';
    })
    .replace(/:where\([^)]*\)/g, '')
    .replace(/:(?:is|not)\(([^)]*)\)/g, '$1')
    .replace(/:{1,2}[a-zA-Z-]+(\([^)]*\))?/g, () => {
      classes++;
      return '';
    });

  const parts = cleaned.split(/[\s>+~]+/).filter(Boolean);
  for (const part of parts) {
    if (part === '*') continue;
    const idMatches = part.match(/#[a-zA-Z0-9_-]+/g);
    if (idMatches) ids += idMatches.length;
    const clsMatches = part.match(/\.[a-zA-Z0-9_-]+/g);
    if (clsMatches) classes += clsMatches.length;
    const tagPart = part.replace(/#[a-zA-Z0-9_-]+/g, '').replace(/\.[a-zA-Z0-9_-]+/g, '');
    if (tagPart && /^[a-zA-Z][a-zA-Z0-9-]*$/.test(tagPart)) {
      tags += 1;
    }
  }
  return [ids, classes, tags];
}

function compareSpecificity(a: [number, number, number], b: [number, number, number]): number {
  if (a[0] !== b[0]) return a[0] - b[0];
  if (a[1] !== b[1]) return a[1] - b[1];
  return a[2] - b[2];
}

function evaluateMediaQuery(atHeader: string, viewportWidth: number, prefersDark: boolean): boolean {
  const lower = atHeader.toLowerCase();
  if (lower.includes('print')) return false;
  if (lower.includes('prefers-color-scheme: dark') && !prefersDark) return false;
  if (lower.includes('prefers-color-scheme: light') && prefersDark) return false;

  const maxW = lower.match(/max-width\s*:\s*(\d+(?:\.\d+)?)px/);
  if (maxW && viewportWidth > Number.parseFloat(maxW[1])) return false;

  const minW = lower.match(/min-width\s*:\s*(\d+(?:\.\d+)?)px/);
  if (minW && viewportWidth < Number.parseFloat(minW[1])) return false;

  return true;
}

function findMatchingBrace(css: string, openIndex: number): number {
  let depth = 1;
  let quote: string | null = null;
  for (let i = openIndex + 1; i < css.length; i++) {
    const ch = css[i];
    if (quote) {
      if (ch === quote && css[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function splitTopLevelCommas(input: string): string[] {
  const out: string[] = [];
  let current = '';
  let parenDepth = 0;
  let bracketDepth = 0;
  let quote: string | null = null;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      current += ch;
      if (ch === quote && input[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') parenDepth++;
    else if (ch === ')' && parenDepth > 0) parenDepth--;
    else if (ch === '[') bracketDepth++;
    else if (ch === ']' && bracketDepth > 0) bracketDepth--;

    if (ch === ',' && parenDepth === 0 && bracketDepth === 0) {
      if (current.trim()) out.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

export function parseCssStylesheet(
  rawCss: string,
  source: 'ua' | 'inline-style-tag' | 'external',
  startId = 1,
  viewportWidth = 1024,
  prefersDark = false
): CssRule[] {
  const css = stripCssComments(rawCss);
  const rules: CssRule[] = [];
  let nextId = startId;
  let i = 0;
  const len = css.length;

  while (i < len) {
    while (i < len && /\s/.test(css[i])) i++;
    if (i >= len) break;

    if (css[i] === '@') {
      const brace = css.indexOf('{', i);
      const semi = css.indexOf(';', i);
      if (semi !== -1 && (brace === -1 || semi < brace)) {
        i = semi + 1;
        continue;
      }
      if (brace !== -1) {
        const atHeader = css.slice(i, brace).trim();
        const closeIdx = findMatchingBrace(css, brace);
        if (closeIdx === -1) break;
        const inner = css.slice(brace + 1, closeIdx);
        const lowerHeader = atHeader.toLowerCase();
        if (
          (lowerHeader.startsWith('@media') && evaluateMediaQuery(atHeader, viewportWidth, prefersDark)) ||
          lowerHeader.startsWith('@layer') ||
          lowerHeader.startsWith('@supports')
        ) {
          const nested = parseCssStylesheet(inner, source, nextId, viewportWidth, prefersDark);
          rules.push(...nested);
          nextId += nested.length;
        }
        i = closeIdx + 1;
        continue;
      }
      break;
    }

    const openBrace = css.indexOf('{', i);
    if (openBrace === -1) break;
    const closeBrace = findMatchingBrace(css, openBrace);
    if (closeBrace === -1) break;

    const selectorText = css.slice(i, openBrace).trim();
    const declText = css.slice(openBrace + 1, closeBrace).trim();
    i = closeBrace + 1;

    if (!selectorText || !declText) continue;
    const declarations = parseDeclarations(declText);
    if (declarations.length === 0) continue;

    const selectors = splitTopLevelCommas(selectorText).filter(
      (s) => s.length > 0 && !s.includes(':hover') && !s.includes('::')
    );

    for (const sel of selectors) {
      rules.push({
        id: nextId++,
        selectorText: sel,
        selectors: [sel],
        declarations,
        source,
        specificity: computeSpecificity(sel),
      });
    }
  }

  return rules;
}

function getElementSiblings(node: ParsNode, nodeMap: Map<number, ParsNode>): ParsNode[] {
  if (!node.parentId) return [];
  const parent = nodeMap.get(node.parentId);
  if (!parent) return [];
  return parent.children.filter((c) => c.nodeType === 'element');
}

function matchesNthFormula(arg: string, pos: number): boolean {
  const clean = arg.replace(/\s+/g, '').toLowerCase();
  if (clean === 'odd') return pos % 2 === 1;
  if (clean === 'even') return pos % 2 === 0;
  if (/^\d+$/.test(clean)) return pos === Number.parseInt(clean, 10);
  const anb = clean.match(/^([+-]?\d*)?n([+-]\d+)?$/);
  if (!anb) return false;
  const aStr = anb[1];
  const a = aStr === '' || aStr === '+' || aStr === undefined ? 1 : aStr === '-' ? -1 : Number.parseInt(aStr, 10);
  const b = anb[2] ? Number.parseInt(anb[2], 10) : 0;
  if (a === 0) return pos === b;
  const n = (pos - b) / a;
  return Number.isInteger(n) && n >= 0;
}

function matchesSimpleSelector(
  node: ParsNode,
  simple: string,
  nodeMap: Map<number, ParsNode>
): boolean {
  if (node.nodeType !== 'element') return false;
  if (simple === '*') return true;

  let remaining = simple.trim();

  // :is(...) and :where(...)
  const listMatches = remaining.match(/:(?:is|where)\(([^)]+)\)/g);
  if (listMatches) {
    for (const lm of listMatches) {
      const openIdx = lm.indexOf('(');
      const inner = lm.slice(openIdx + 1, -1);
      const subSelectors = splitTopLevelCommas(inner);
      const anyMatch = subSelectors.some((sub) => matchesComplexSelector(node, sub, nodeMap));
      if (!anyMatch) return false;
      remaining = remaining.replace(lm, '');
    }
  }

  // :not(inner)
  const notMatches = remaining.match(/:not\(([^)]+)\)/g);
  if (notMatches) {
    for (const nm of notMatches) {
      const inner = nm.slice(5, -1).trim();
      const subSelectors = splitTopLevelCommas(inner);
      if (subSelectors.some((sub) => matchesComplexSelector(node, sub, nodeMap))) {
        return false;
      }
      remaining = remaining.replace(nm, '');
    }
  }

  // Structural pseudo-classes
  const pseudoMatches = remaining.match(/:[a-zA-Z-]+(\([^)]*\))?/g);
  if (pseudoMatches) {
    for (const pm of pseudoMatches) {
      const lowerPm = pm.toLowerCase();
      if (lowerPm === ':root') {
        if (node.tagName !== 'html') return false;
      } else if (lowerPm === ':empty') {
        const hasVisibleChild = node.children.some(
          (c) => c.nodeType === 'element' || (c.nodeType === 'text' && c.textContent.trim().length > 0)
        );
        if (hasVisibleChild) return false;
      } else if (lowerPm === ':first-child' || lowerPm === ':last-child' || lowerPm === ':only-child' || lowerPm.startsWith(':nth-child(')) {
        const siblings = getElementSiblings(node, nodeMap);
        const idx = siblings.findIndex((s) => s.id === node.id);
        if (idx === -1) return false;
        if (lowerPm === ':first-child' && idx !== 0) return false;
        if (lowerPm === ':last-child' && idx !== siblings.length - 1) return false;
        if (lowerPm === ':only-child' && siblings.length !== 1) return false;
        if (lowerPm.startsWith(':nth-child(')) {
          const arg = lowerPm.slice(11, -1).trim();
          if (!matchesNthFormula(arg, idx + 1)) return false;
        }
      } else if (lowerPm === ':focus' || lowerPm === ':active' || lowerPm === ':visited' || lowerPm === ':link') {
        if (lowerPm === ':link' && node.tagName !== 'a') return false;
        if (lowerPm === ':focus' || lowerPm === ':active' || lowerPm === ':visited') return false;
      }
      remaining = remaining.replace(pm, '');
    }
  }

  // Attribute selectors [attr], [attr="v"], [attr^="v"], [attr$="v"], [attr*="v"]
  const attrMatches = remaining.match(/\[([^\]]+)\]/g);
  if (attrMatches) {
    for (const am of attrMatches) {
      const inner = am.slice(1, -1);
      const opMatch = inner.match(/^([a-zA-Z0-9_-]+)\s*([*^$~|]?=)\s*(.+)$/);
      if (!opMatch) {
        if (!(inner.trim().toLowerCase() in node.attrs)) return false;
      } else {
        const k = opMatch[1].trim().toLowerCase();
        const op = opMatch[2];
        const v = opMatch[3].trim().replace(/^['"]|['"]$/g, '');
        const actual = node.attrs[k];
        if (actual === undefined) return false;
        if (op === '=' && actual !== v) return false;
        if (op === '^=' && !actual.startsWith(v)) return false;
        if (op === '$=' && !actual.endsWith(v)) return false;
        if (op === '*=' && !actual.includes(v)) return false;
        if (op === '~=' && !actual.split(/\s+/).includes(v)) return false;
      }
      remaining = remaining.replace(am, '');
    }
  }

  const idMatch = remaining.match(/#([a-zA-Z0-9_-]+)/);
  if (idMatch) {
    if (node.attrs.id !== idMatch[1]) return false;
    remaining = remaining.replace(idMatch[0], '');
  }

  const classMatches = remaining.match(/\.([a-zA-Z0-9_-]+)/g);
  if (classMatches) {
    const nodeClasses = (node.attrs.class || '').split(/\s+/).filter(Boolean);
    for (const cm of classMatches) {
      const clsName = cm.slice(1);
      if (!nodeClasses.includes(clsName)) return false;
      remaining = remaining.replace(cm, '');
    }
  }

  if (remaining.length > 0 && remaining !== '*') {
    if (node.tagName !== remaining.toLowerCase()) return false;
  }

  return true;
}

function matchesComplexSelector(
  node: ParsNode,
  selector: string,
  nodeMap: Map<number, ParsNode>
): boolean {
  const tokens = selector
    .trim()
    .replace(/\s*([>+~])\s*/g, ' $1 ')
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return false;

  const last = tokens[tokens.length - 1];
  if (['>', '+', '~'].includes(last) || !matchesSimpleSelector(node, last, nodeMap)) {
    return false;
  }

  if (tokens.length === 1) return true;

  let current: ParsNode | undefined = node;
  let idx = tokens.length - 2;

  while (idx >= 0) {
    const token = tokens[idx];
    if (token === '>') {
      idx--;
      const parentSelector = tokens[idx];
      if (!parentSelector || !current?.parentId) return false;
      const parent = nodeMap.get(current.parentId);
      if (!parent || !matchesSimpleSelector(parent, parentSelector, nodeMap)) return false;
      current = parent;
      idx--;
    } else if (token === '+') {
      idx--;
      const prevSelector = tokens[idx];
      if (!prevSelector || !current) return false;
      const siblings = getElementSiblings(current, nodeMap);
      const pos = siblings.findIndex((s) => s.id === current!.id);
      if (pos <= 0) return false;
      const prev = siblings[pos - 1];
      if (!matchesSimpleSelector(prev, prevSelector, nodeMap)) return false;
      current = prev;
      idx--;
    } else if (token === '~') {
      idx--;
      const prevSelector = tokens[idx];
      if (!prevSelector || !current) return false;
      const siblings = getElementSiblings(current, nodeMap);
      const pos = siblings.findIndex((s) => s.id === current!.id);
      let matchedPrev: ParsNode | undefined;
      for (let s = pos - 1; s >= 0; s--) {
        if (matchesSimpleSelector(siblings[s], prevSelector, nodeMap)) {
          matchedPrev = siblings[s];
          break;
        }
      }
      if (!matchedPrev) return false;
      current = matchedPrev;
      idx--;
    } else {
      let ancestor: ParsNode | undefined = current?.parentId ? nodeMap.get(current.parentId) : undefined;
      let matched = false;
      while (ancestor && ancestor.nodeType === 'element') {
        if (matchesSimpleSelector(ancestor, token, nodeMap)) {
          current = ancestor;
          matched = true;
          break;
        }
        ancestor = ancestor.parentId ? nodeMap.get(ancestor.parentId) : undefined;
      }
      if (!matched) return false;
      idx--;
    }
  }

  return true;
}

const DEFAULT_COMPUTED_STYLE: ComputedStyle = {
  display: 'inline',
  color: '#0f172a',
  backgroundColor: 'transparent',
  fontSize: '15px',
  fontWeight: '400',
  fontStyle: 'normal',
  fontFamily: 'DM Sans, sans-serif',
  lineHeight: '1.6',
  textAlign: 'left',
  textTransform: 'none',
  letterSpacing: 'normal',
  marginTop: '0px',
  marginRight: '0px',
  marginBottom: '0px',
  marginLeft: '0px',
  paddingTop: '0px',
  paddingRight: '0px',
  paddingBottom: '0px',
  paddingLeft: '0px',
  width: 'auto',
  maxWidth: 'none',
  minWidth: '0px',
  height: 'auto',
  gap: '0px',
  flexDirection: 'row',
  justifyContent: 'flex-start',
  alignItems: 'stretch',
  flexWrap: 'nowrap',
  gridTemplateColumns: 'none',
  borderColor: 'transparent',
  borderWidth: '0px',
  borderRadius: '0px',
  boxShadow: 'none',
  opacity: '1',
  textDecoration: 'none',
  listStyleType: 'disc',
  customVars: {},
};

function resolveCssVariables(val: string, vars: Record<string, string>, depth = 0): string {
  let out = val;
  if (out.includes('var(') && depth <= 4) {
    out = out.replace(/var\(\s*(--[a-zA-Z0-9_-]+)\s*(?:,\s*([^)]+))?\)/g, (_full, name: string, fallback?: string) => {
      const resolved = vars[name];
      if (resolved !== undefined) {
        return resolveCssVariables(resolved, vars, depth + 1);
      }
      if (fallback !== undefined) {
        return resolveCssVariables(fallback.trim(), vars, depth + 1);
      }
      return _full;
    });
  }
  const calcMatch = out.match(/^calc\(\s*(-?\d+(?:\.\d+)?)px\s*([+-])\s*(-?\d+(?:\.\d+)?)px\s*\)$/i);
  if (calcMatch) {
    const a = Number.parseFloat(calcMatch[1]);
    const b = Number.parseFloat(calcMatch[3]);
    const res = calcMatch[2] === '+' ? a + b : a - b;
    return `${Math.round(res)}px`;
  }
  return out;
}

function applyDeclaration(style: ComputedStyle, prop: string, rawVal: string, vars: Record<string, string>): void {
  if (prop.startsWith('--')) {
    vars[prop] = rawVal;
    return;
  }
  const val = resolveCssVariables(rawVal, vars);
  if (val.includes('var(')) return;

  switch (prop) {
    case 'display': style.display = val; break;
    case 'color': style.color = val; break;
    case 'background-color': style.backgroundColor = val; break;
    case 'font-size': style.fontSize = val; break;
    case 'font-weight': style.fontWeight = val; break;
    case 'font-style': style.fontStyle = val; break;
    case 'font-family': style.fontFamily = val; break;
    case 'line-height': style.lineHeight = val; break;
    case 'text-align': style.textAlign = val; break;
    case 'text-transform': style.textTransform = val; break;
    case 'letter-spacing': style.letterSpacing = val; break;
    case 'margin-top': style.marginTop = val; break;
    case 'margin-right': style.marginRight = val; break;
    case 'margin-bottom': style.marginBottom = val; break;
    case 'margin-left': style.marginLeft = val; break;
    case 'padding-top': style.paddingTop = val; break;
    case 'padding-right': style.paddingRight = val; break;
    case 'padding-bottom': style.paddingBottom = val; break;
    case 'padding-left': style.paddingLeft = val; break;
    case 'width': style.width = val; break;
    case 'max-width': style.maxWidth = val; break;
    case 'min-width': style.minWidth = val; break;
    case 'height': style.height = val; break;
    case 'gap': style.gap = val; break;
    case 'flex-direction': style.flexDirection = val; break;
    case 'justify-content': style.justifyContent = val; break;
    case 'align-items': style.alignItems = val; break;
    case 'flex-wrap': style.flexWrap = val; break;
    case 'grid-template-columns': style.gridTemplateColumns = val; break;
    case 'border-color': style.borderColor = val; break;
    case 'border-width': style.borderWidth = val; break;
    case 'border-radius': style.borderRadius = val; break;
    case 'box-shadow': style.boxShadow = val; break;
    case 'opacity': style.opacity = val; break;
    case 'text-decoration': style.textDecoration = val; break;
    case 'list-style-type': style.listStyleType = val; break;
  }
}

export function runCssomEngine(
  documentNode: ParsNode,
  inlineStyleTexts: string[],
  externalStylesheets: string[],
  viewportWidth = 1024,
  prefersDark = false
): { cssRules: CssRule[]; cssVarCount: number; cssomMs: number } {
  const start = performance.now();

  const uaRules = parseCssStylesheet(UA_DEFAULT_CSS, 'ua', 1, viewportWidth, prefersDark);
  let nextId = uaRules.length + 1;

  const docRules: CssRule[] = [];
  for (const cssText of inlineStyleTexts) {
    const parsed = parseCssStylesheet(cssText, 'inline-style-tag', nextId, viewportWidth, prefersDark);
    docRules.push(...parsed);
    nextId += parsed.length;
  }

  const extRules: CssRule[] = [];
  for (const cssText of externalStylesheets) {
    const compacted = stripCssComments(cssText)
      .replace(/@font-face\s*\{[^}]*\}/gi, '')
      .replace(/@(?:-webkit-)?keyframes\s+[^{]+\{(?:[^{}]*|\{[^}]*\})*\}/gi, '');
    const capped = compacted.length > 180_000 ? compacted.slice(0, 180_000) : compacted;
    const parsed = parseCssStylesheet(capped, 'external', nextId, viewportWidth, prefersDark);
    extRules.push(...parsed);
    nextId += parsed.length;
  }

  const allRules = [...uaRules, ...extRules, ...docRules];
  const uniqueCssVars = new Set<string>();
  for (const r of allRules) {
    for (const d of r.declarations) {
      if (d.property.startsWith('--')) uniqueCssVars.add(d.property);
    }
  }

  interface IndexedRuleEntry {
    rule: CssRule;
    order: number;
  }
  const rulesById = new Map<string, IndexedRuleEntry[]>();
  const rulesByClass = new Map<string, IndexedRuleEntry[]>();
  const rulesByTag = new Map<string, IndexedRuleEntry[]>();
  const universalRules: IndexedRuleEntry[] = [];

  const extractRightmostKey = (sel: string): { kind: 'id' | 'class' | 'tag' | 'universal'; key: string } => {
    const tokens = sel.trim().replace(/\s*([>+~])\s*/g, ' $1 ').split(/\s+/).filter(Boolean);
    const last = tokens[tokens.length - 1] ?? '*';
    const stripped = last
      .replace(/:(?:is|where|not)\([^)]*\)/g, '')
      .replace(/\[[^\]]*\]/g, '')
      .replace(/:{1,2}[a-zA-Z-]+(\([^)]*\))?/g, '');
    const idMatch = stripped.match(/#([a-zA-Z0-9_-]+)/);
    if (idMatch) return { kind: 'id', key: idMatch[1] };
    const clsMatch = stripped.match(/\.([a-zA-Z0-9_-]+)/);
    if (clsMatch) return { kind: 'class', key: clsMatch[1] };
    const tagMatch = stripped.match(/^([a-zA-Z][a-zA-Z0-9-]*)/);
    if (tagMatch) return { kind: 'tag', key: tagMatch[1].toLowerCase() };
    return { kind: 'universal', key: '*' };
  };

  for (let r = 0; r < allRules.length; r++) {
    const rule = allRules[r];
    const entry: IndexedRuleEntry = { rule, order: r };
    const bucket = extractRightmostKey(rule.selectorText);
    if (bucket.kind === 'id') {
      const list = rulesById.get(bucket.key);
      if (list) list.push(entry);
      else rulesById.set(bucket.key, [entry]);
    } else if (bucket.kind === 'class') {
      const list = rulesByClass.get(bucket.key);
      if (list) list.push(entry);
      else rulesByClass.set(bucket.key, [entry]);
    } else if (bucket.kind === 'tag') {
      const list = rulesByTag.get(bucket.key);
      if (list) list.push(entry);
      else rulesByTag.set(bucket.key, [entry]);
    } else {
      universalRules.push(entry);
    }
  }

  const nodeMap = new Map<number, ParsNode>();
  const stack: ParsNode[] = [documentNode];
  while (stack.length > 0) {
    const n = stack.pop()!;
    nodeMap.set(n.id, n);
    for (let i = n.children.length - 1; i >= 0; i--) {
      stack.push(n.children[i]);
    }
  }

  function resolveNodeStyle(
    node: ParsNode,
    parentStyle: ComputedStyle,
    parentVars: Record<string, string>
  ): void {
    if (node.nodeType === 'element') {
      const inheritedVars: Record<string, string> = { ...parentVars };
      const resolved: ComputedStyle = {
        ...DEFAULT_COMPUTED_STYLE,
        color: parentStyle.color,
        fontSize: parentStyle.fontSize,
        fontWeight: parentStyle.fontWeight,
        fontStyle: parentStyle.fontStyle,
        fontFamily: parentStyle.fontFamily,
        lineHeight: parentStyle.lineHeight,
        textAlign: parentStyle.textAlign,
        textTransform: parentStyle.textTransform,
        letterSpacing: parentStyle.letterSpacing,
        listStyleType: parentStyle.listStyleType,
        customVars: inheritedVars,
      };

      const candidates: IndexedRuleEntry[] = [...universalRules];
      const tagBucket = rulesByTag.get(node.tagName);
      if (tagBucket) candidates.push(...tagBucket);
      if (node.attrs.id) {
        const idBucket = rulesById.get(node.attrs.id);
        if (idBucket) candidates.push(...idBucket);
      }
      if (node.attrs.class) {
        const classes = node.attrs.class.split(/\s+/);
        for (let c = 0; c < classes.length; c++) {
          if (!classes[c]) continue;
          const clsBucket = rulesByClass.get(classes[c]);
          if (clsBucket) candidates.push(...clsBucket);
        }
      }

      const matched: IndexedRuleEntry[] = [];
      const seenRuleIds = new Set<number>();
      for (let i = 0; i < candidates.length; i++) {
        const cand = candidates[i];
        if (seenRuleIds.has(cand.rule.id)) continue;
        seenRuleIds.add(cand.rule.id);
        if (matchesComplexSelector(node, cand.rule.selectorText, nodeMap)) {
          matched.push(cand);
        }
      }

      matched.sort((a, b) => {
        const srcA = a.rule.source === 'ua' ? 0 : 1;
        const srcB = b.rule.source === 'ua' ? 0 : 1;
        if (srcA !== srcB) return srcA - srcB;
        const specCmp = compareSpecificity(a.rule.specificity, b.rule.specificity);
        if (specCmp !== 0) return specCmp;
        return a.order - b.order;
      });

      // Pass 1: register CSS custom properties first so declarations in same rule resolve them
      for (const m of matched) {
        for (const decl of m.rule.declarations) {
          if (decl.property.startsWith('--')) {
            inheritedVars[decl.property] = decl.value;
          }
        }
      }
      const inlineDecls = node.attrs.style ? parseDeclarations(node.attrs.style) : [];
      for (const decl of inlineDecls) {
        if (decl.property.startsWith('--')) {
          inheritedVars[decl.property] = decl.value;
        }
      }

      // Pass 2: apply regular and !important declarations
      const importantDecls: CssDeclaration[] = [];
      for (const m of matched) {
        for (const decl of m.rule.declarations) {
          if (decl.property.startsWith('--')) continue;
          if (decl.important) {
            importantDecls.push(decl);
          } else {
            applyDeclaration(resolved, decl.property, decl.value, inheritedVars);
          }
        }
      }

      for (const decl of inlineDecls) {
        if (decl.property.startsWith('--')) continue;
        if (decl.important) {
          importantDecls.push(decl);
        } else {
          applyDeclaration(resolved, decl.property, decl.value, inheritedVars);
        }
      }

      for (const decl of importantDecls) {
        applyDeclaration(resolved, decl.property, decl.value, inheritedVars);
      }

      const trace: MatchedRuleTrace[] = matched
        .filter((m) => m.rule.source !== 'ua' || m.rule.declarations.length > 0)
        .slice(-12)
        .reverse()
        .map((m) => ({
          selector: m.rule.selectorText,
          specificity: m.rule.specificity,
          source: m.rule.source,
          properties: m.rule.declarations.map((d) => `${d.property}: ${d.value}`),
        }));

      node.computedStyle = resolved;
      node.matchedRulesCount = matched.length;
      node.matchedRules = trace;

      for (const child of node.children) {
        resolveNodeStyle(child, resolved, inheritedVars);
      }
      return;
    }

    for (const child of node.children) {
      resolveNodeStyle(child, parentStyle, parentVars);
    }
  }

  resolveNodeStyle(documentNode, DEFAULT_COMPUTED_STYLE, {});

  const cssomMs = Number((performance.now() - start).toFixed(3));
  return { cssRules: allRules, cssVarCount: uniqueCssVars.size, cssomMs };
}
