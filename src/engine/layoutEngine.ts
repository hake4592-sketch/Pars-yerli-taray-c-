import type { LayoutBox, ParsNode } from './types.ts';

const SKIP_TAGS = new Set(['head', 'script', 'style', 'meta', 'link', 'title', 'noscript', 'template', 'svg']);

function parsePx(val: string | undefined, availWidth: number, fallback = 0): number {
  if (!val || val === 'auto' || val === 'none') return fallback;
  const num = Number.parseFloat(val);
  if (Number.isNaN(num)) return fallback;
  if (val.endsWith('%')) return Math.round((num / 100) * availWidth);
  if (val.endsWith('rem') || val.endsWith('em')) return Math.round(num * 16);
  return Math.round(num);
}

export function buildLayoutTree(documentNode: ParsNode, viewportWidth = 1024): {
  layoutTree: LayoutBox;
  layoutBoxCount: number;
  layoutMs: number;
} {
  const start = performance.now();
  let nextBoxId = 1;
  let layoutBoxCount = 0;

  function buildBox(node: ParsNode, x: number, y: number, availWidth: number): LayoutBox | null {
    if (node.nodeType === 'comment') return null;

    if (node.nodeType === 'text') {
      const trimmed = node.textContent.replace(/\s+/g, ' ').trim();
      if (!trimmed) return null;
      const charWidth = 8;
      const estLines = Math.max(1, Math.ceil((trimmed.length * charWidth) / Math.max(availWidth, 120)));
      const height = estLines * 24;
      layoutBoxCount++;
      return {
        id: nextBoxId++,
        nodeId: node.id,
        tagName: '#text',
        boxType: 'text',
        x,
        y,
        width: Math.min(availWidth, trimmed.length * charWidth),
        height,
        marginTop: 0,
        marginRight: 0,
        marginBottom: 0,
        marginLeft: 0,
        padding: [0, 0, 0, 0],
        textPreview: trimmed.slice(0, 72),
        children: [],
      };
    }

    if (node.nodeType === 'element') {
      if (SKIP_TAGS.has(node.tagName)) return null;
      const style = node.computedStyle;
      if (style?.display === 'none') return null;

      const isImage = node.tagName === 'img';
      const isFlex = style?.display === 'flex' || style?.display === 'inline-flex';
      const isGrid = style?.display === 'grid' || style?.display === 'inline-grid';
      const isInline = style?.display === 'inline' || style?.display === 'inline-block';

      const boxType: LayoutBox['boxType'] = isImage
        ? 'image'
        : isFlex
        ? 'flex'
        : isGrid
        ? 'grid'
        : isInline
        ? 'inline'
        : 'block';

      const mTop = parsePx(style?.marginTop, availWidth, 0);
      const mRight = style?.marginRight === 'auto' ? 0 : parsePx(style?.marginRight, availWidth, 0);
      const mBottom = parsePx(style?.marginBottom, availWidth, 0);
      const mLeft = style?.marginLeft === 'auto' ? 0 : parsePx(style?.marginLeft, availWidth, 0);

      const pTop = parsePx(style?.paddingTop, availWidth, 0);
      const pRight = parsePx(style?.paddingRight, availWidth, 0);
      const pBottom = parsePx(style?.paddingBottom, availWidth, 0);
      const pLeft = parsePx(style?.paddingLeft, availWidth, 0);

      const explicitWidth = style?.width && style.width !== 'auto'
        ? parsePx(style.width, availWidth, availWidth)
        : availWidth;
      const maxW = style?.maxWidth && style.maxWidth !== 'none'
        ? parsePx(style.maxWidth, availWidth, availWidth)
        : availWidth;
      const boxWidth = isImage
        ? Math.min(availWidth, parsePx(node.attrs.width, availWidth, 320))
        : Math.max(80, Math.min(availWidth - mLeft - mRight, explicitWidth, maxW));

      const centeredOffset =
        style?.marginLeft === 'auto' && style?.marginRight === 'auto' && boxWidth < availWidth
          ? Math.round((availWidth - boxWidth) / 2)
          : mLeft;

      const boxX = x + centeredOffset;
      const boxY = y + mTop;
      const innerX = boxX + pLeft;
      const innerWidth = Math.max(60, boxWidth - pLeft - pRight);
      const gap = parsePx(style?.gap, innerWidth, 0);

      const children: LayoutBox[] = [];
      let cursorY = boxY + pTop;

      if (isFlex && style?.flexDirection !== 'column') {
        const elementChildren = node.children.filter(
          (c) => c.nodeType === 'element' && !SKIP_TAGS.has(c.tagName) && c.computedStyle?.display !== 'none'
        );
        const colCount = Math.max(1, elementChildren.length);
        const slotWidth = Math.max(60, Math.floor((innerWidth - gap * (colCount - 1)) / colCount));
        let rowX = innerX;
        let maxRowHeight = 24;

        for (const child of node.children) {
          const childBox = buildBox(child, rowX, cursorY, slotWidth);
          if (childBox) {
            children.push(childBox);
            if (childBox.boxType !== 'text') {
              rowX += childBox.width + gap;
              maxRowHeight = Math.max(maxRowHeight, childBox.height + childBox.marginTop + childBox.marginBottom);
            }
          }
        }
        cursorY += maxRowHeight;
      } else if (isGrid) {
        const colMatch = style?.gridTemplateColumns.match(/repeat\((\d+)/);
        const explicitCols = colMatch
          ? Number.parseInt(colMatch[1], 10)
          : Math.max(1, style?.gridTemplateColumns.split(/\s+/).filter((s) => s && s !== 'none').length || 2);
        const cols = Math.min(6, Math.max(1, explicitCols));
        const slotWidth = Math.max(60, Math.floor((innerWidth - gap * (cols - 1)) / cols));
        let colIdx = 0;
        let rowY = cursorY;
        let rowHeight = 24;

        for (const child of node.children) {
          const cellX = innerX + colIdx * (slotWidth + gap);
          const childBox = buildBox(child, cellX, rowY, slotWidth);
          if (childBox) {
            children.push(childBox);
            rowHeight = Math.max(rowHeight, childBox.height + childBox.marginTop + childBox.marginBottom);
            colIdx++;
            if (colIdx >= cols) {
              colIdx = 0;
              rowY += rowHeight + gap;
              rowHeight = 24;
            }
          }
        }
        cursorY = colIdx === 0 ? rowY : rowY + rowHeight;
      } else {
        for (const child of node.children) {
          const childBox = buildBox(child, innerX, cursorY, innerWidth);
          if (childBox) {
            children.push(childBox);
            if (childBox.boxType !== 'inline') {
              cursorY += childBox.marginTop + childBox.height + childBox.marginBottom;
            }
          }
        }
      }

      const explicitH = style?.height && style.height !== 'auto'
        ? parsePx(style.height, availWidth, 0)
        : 0;
      const contentHeight = isImage
        ? Math.max(100, parsePx(node.attrs.height, availWidth, 160))
        : Math.max(24, explicitH, cursorY - (boxY + pTop));

      const totalHeight = pTop + contentHeight + pBottom;
      layoutBoxCount++;

      return {
        id: nextBoxId++,
        nodeId: node.id,
        tagName: node.tagName,
        boxType,
        x: boxX,
        y: boxY,
        width: boxWidth,
        height: totalHeight,
        marginTop: mTop,
        marginRight: mRight,
        marginBottom: mBottom,
        marginLeft: centeredOffset,
        padding: [pTop, pRight, pBottom, pLeft],
        backgroundColor: style?.backgroundColor !== 'transparent' ? style?.backgroundColor : undefined,
        children,
      };
    }

    let cursorY = 0;
    const children: LayoutBox[] = [];
    for (const child of node.children) {
      const box = buildBox(child, 0, cursorY, viewportWidth);
      if (box) {
        children.push(box);
        cursorY += box.marginTop + box.height + box.marginBottom;
      }
    }
    layoutBoxCount++;
    return {
      id: nextBoxId++,
      nodeId: node.id,
      tagName: '#document',
      boxType: 'block',
      x: 0,
      y: 0,
      width: viewportWidth,
      height: Math.max(400, cursorY),
      marginTop: 0,
      marginRight: 0,
      marginBottom: 0,
      marginLeft: 0,
      padding: [0, 0, 0, 0],
      children,
    };
  }

  const layoutTree = buildBox(documentNode, 0, 0, viewportWidth) ?? {
    id: 1,
    nodeId: documentNode.id,
    tagName: '#document',
    boxType: 'block',
    x: 0,
    y: 0,
    width: viewportWidth,
    height: 400,
    marginTop: 0,
    marginRight: 0,
    marginBottom: 0,
    marginLeft: 0,
    padding: [0, 0, 0, 0],
    children: [],
  };

  const layoutMs = Number((performance.now() - start).toFixed(3));
  return { layoutTree, layoutBoxCount, layoutMs };
}
