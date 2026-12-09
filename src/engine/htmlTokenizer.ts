import type { HtmlToken } from './types.ts';

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  copy: '©',
  reg: '®',
  trade: '™',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  laquo: '«',
  raquo: '»',
  bull: '•',
  middot: '·',
  euro: '€',
  lira: '₤',
  ccedil: 'ç',
  Ccedil: 'Ç',
  ouml: 'ö',
  Ouml: 'Ö',
  uuml: 'ü',
  Uuml: 'Ü',
  scedil: 'ş',
  Scedil: 'Ş',
  gbreve: 'ğ',
  Gbreve: 'Ğ',
  idot: 'İ',
  inodot: 'ı',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  rarr: '→',
  larr: '←',
  uarr: '↑',
  darr: '↓',
  times: '×',
  divide: '÷',
  minus: '−',
  plusmn: '±',
  deg: '°',
  sect: '§',
  check: '✓',
};

export function decodeHtmlEntities(input: string): string {
  if (!input.includes('&')) return input;
  return input.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z0-9]+);/g, (full, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      if (!Number.isNaN(code) && code > 0 && code <= 0x10ffff) {
        return String.fromCodePoint(code);
      }
      return full;
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      if (!Number.isNaN(code) && code > 0 && code <= 0x10ffff) {
        return String.fromCodePoint(code);
      }
      return full;
    }
    return NAMED_ENTITIES[entity] ?? full;
  });
}

const RAWTEXT_TAGS = new Set(['script', 'style', 'textarea', 'title']);

function isWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\n' || ch === '\r' || ch === '\t' || ch === '\f';
}

function isAsciiAlpha(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

export function tokenizeHtml(html: string): { tokens: HtmlToken[]; tokenizationMs: number } {
  const start = performance.now();
  const tokens: HtmlToken[] = [];
  const len = html.length;
  let i = 0;

  while (i < len) {
    const lt = html.indexOf('<', i);
    if (lt === -1) {
      const tail = decodeHtmlEntities(html.slice(i));
      if (tail.length > 0) {
        tokens.push({ type: 'text', data: tail });
      }
      break;
    }

    if (lt > i) {
      const textChunk = decodeHtmlEntities(html.slice(i, lt));
      if (textChunk.length > 0) {
        tokens.push({ type: 'text', data: textChunk });
      }
    }

    // Comment <!-- ... -->
    if (html.startsWith('<!--', lt)) {
      const endComment = html.indexOf('-->', lt + 4);
      if (endComment === -1) {
        tokens.push({ type: 'comment', data: html.slice(lt + 4) });
        break;
      }
      tokens.push({ type: 'comment', data: html.slice(lt + 4, endComment) });
      i = endComment + 3;
      continue;
    }

    // DOCTYPE <!DOCTYPE ...>
    if (html.slice(lt, lt + 9).toUpperCase() === '<!DOCTYPE') {
      const gt = html.indexOf('>', lt + 9);
      if (gt === -1) {
        tokens.push({ type: 'doctype', name: 'html' });
        break;
      }
      const name = html.slice(lt + 9, gt).trim().toLowerCase() || 'html';
      tokens.push({ type: 'doctype', name });
      i = gt + 1;
      continue;
    }

    // CDATA or bogus <!...>
    if (html[lt + 1] === '!' || html[lt + 1] === '?') {
      const gt = html.indexOf('>', lt + 2);
      if (gt === -1) {
        i = len;
        break;
      }
      i = gt + 1;
      continue;
    }

    // End tag </tag>
    if (html[lt + 1] === '/') {
      const gt = html.indexOf('>', lt + 2);
      if (gt === -1) {
        i = len;
        break;
      }
      const tagName = html.slice(lt + 2, gt).trim().toLowerCase().split(/\s+/)[0] || '';
      if (tagName) {
        tokens.push({ type: 'endTag', tagName });
      }
      i = gt + 1;
      continue;
    }

    // Start tag <tag ...>
    const nextChar = html[lt + 1];
    if (!nextChar || !isAsciiAlpha(nextChar)) {
      tokens.push({ type: 'text', data: '<' });
      i = lt + 1;
      continue;
    }

    let cursor = lt + 1;
    while (cursor < len && !isWhitespace(html[cursor]) && html[cursor] !== '>' && html[cursor] !== '/') {
      cursor++;
    }
    const tagName = html.slice(lt + 1, cursor).toLowerCase();
    const attrs: Record<string, string> = {};
    let selfClosing = false;

    while (cursor < len) {
      while (cursor < len && isWhitespace(html[cursor])) {
        cursor++;
      }
      if (cursor >= len) break;
      if (html[cursor] === '>') {
        cursor++;
        break;
      }
      if (html[cursor] === '/') {
        selfClosing = true;
        cursor++;
        if (html[cursor] === '>') {
          cursor++;
        }
        break;
      }

      // Attribute name
      const attrStart = cursor;
      while (
        cursor < len &&
        !isWhitespace(html[cursor]) &&
        html[cursor] !== '=' &&
        html[cursor] !== '>' &&
        html[cursor] !== '/'
      ) {
        cursor++;
      }
      const attrName = html.slice(attrStart, cursor).toLowerCase();
      while (cursor < len && isWhitespace(html[cursor])) {
        cursor++;
      }

      let attrValue = '';
      if (html[cursor] === '=') {
        cursor++;
        while (cursor < len && isWhitespace(html[cursor])) {
          cursor++;
        }
        if (cursor < len && (html[cursor] === '"' || html[cursor] === "'")) {
          const quote = html[cursor];
          cursor++;
          const valStart = cursor;
          const endQuote = html.indexOf(quote, cursor);
          if (endQuote === -1) {
            attrValue = decodeHtmlEntities(html.slice(valStart));
            cursor = len;
          } else {
            attrValue = decodeHtmlEntities(html.slice(valStart, endQuote));
            cursor = endQuote + 1;
          }
        } else {
          const valStart = cursor;
          while (cursor < len && !isWhitespace(html[cursor]) && html[cursor] !== '>') {
            cursor++;
          }
          attrValue = decodeHtmlEntities(html.slice(valStart, cursor));
        }
      }

      if (attrName && !(attrName in attrs)) {
        attrs[attrName] = attrValue;
      }
    }

    tokens.push({ type: 'startTag', tagName, attrs, selfClosing });

    // Rawtext state for <script>, <style>, <textarea>, <title>
    if (!selfClosing && RAWTEXT_TAGS.has(tagName)) {
      const closeRe = new RegExp(`</${tagName}(?=[\\s>/])`, 'gi');
      closeRe.lastIndex = cursor;
      const closeMatch = closeRe.exec(html);
      const closeIdx = closeMatch ? closeMatch.index : -1;

      if (closeIdx === -1) {
        const rawText = html.slice(cursor);
        if (rawText) {
          tokens.push({
            type: 'text',
            data: tagName === 'title' ? decodeHtmlEntities(rawText) : rawText,
          });
        }
        i = len;
        continue;
      } else {
        const rawText = html.slice(cursor, closeIdx);
        if (rawText) {
          tokens.push({
            type: 'text',
            data: tagName === 'title' ? decodeHtmlEntities(rawText) : rawText,
          });
        }
        const closeGt = html.indexOf('>', closeIdx);
        tokens.push({ type: 'endTag', tagName });
        i = closeGt === -1 ? len : closeGt + 1;
        continue;
      }
    }

    i = cursor;
  }

  const tokenizationMs = Number((performance.now() - start).toFixed(3));
  return { tokens, tokenizationMs };
}
