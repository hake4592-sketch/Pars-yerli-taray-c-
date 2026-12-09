import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import type { ParsNode } from '../engine/types.ts';

interface DomTreeExplorerProps {
  root: ParsNode;
  selectedNodeId: number | null;
  onSelectNode: (nodeId: number) => void;
}

function summarizeNode(node: ParsNode): string {
  if (node.nodeType === 'text') {
    return node.textContent.replace(/\s+/g, ' ').trim().slice(0, 48);
  }
  if (node.nodeType === 'comment') {
    return `<!-- ${node.textContent.trim().slice(0, 36)} -->`;
  }
  const idPart = node.attrs.id ? `#${node.attrs.id}` : '';
  const clsPart = node.attrs.class
    ? '.' + node.attrs.class.trim().split(/\s+/).slice(0, 2).join('.')
    : '';
  return `<${node.tagName}${idPart}${clsPart}>`;
}

function nodeMatchesQuery(node: ParsNode, query: string): boolean {
  if (!query) return true;
  const q = query.toLowerCase();
  if (node.tagName.toLowerCase().includes(q)) return true;
  if (node.attrs.id?.toLowerCase().includes(q)) return true;
  if (node.attrs.class?.toLowerCase().includes(q)) return true;
  if (node.textContent.toLowerCase().includes(q)) return true;
  return node.children.some((c) => nodeMatchesQuery(c, q));
}

const DomTreeItem: React.FC<{
  node: ParsNode;
  selectedNodeId: number | null;
  onSelectNode: (nodeId: number) => void;
  query: string;
}> = ({ node, selectedNodeId, onSelectNode, query }) => {
  const [expanded, setExpanded] = useState(node.depth < 3 || Boolean(query));

  if (node.nodeType === 'text' && !node.textContent.trim()) {
    return null;
  }

  if (query && !nodeMatchesQuery(node, query)) {
    return null;
  }

  const hasChildren = node.children.some(
    (c) => c.nodeType !== 'text' || c.textContent.trim().length > 0
  );
  const isSelected = selectedNodeId === node.id;

  return (
    <div className="select-none">
      <div
        onClick={() => onSelectNode(node.id)}
        style={{ paddingLeft: `${Math.min(node.depth, 10) * 12 + 4}px` }}
        className={`flex cursor-pointer items-center gap-1.5 rounded px-1.5 py-1 font-mono text-xs transition-colors ${
          isSelected
            ? 'bg-red-50 text-red-900 dark:bg-red-950/50 dark:text-red-200'
            : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70'
        }`}
      >
        {hasChildren ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setExpanded((prev) => !prev);
            }}
            aria-label={expanded ? 'Daralt' : 'Genişlet'}
            className="flex h-4 w-4 shrink-0 items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </button>
        ) : (
          <span className="h-4 w-4 shrink-0" />
        )}

        {node.nodeType === 'text' ? (
          <span className="truncate text-slate-500 dark:text-slate-400">
            &ldquo;{summarizeNode(node)}&rdquo;
          </span>
        ) : node.nodeType === 'comment' ? (
          <span className="truncate text-slate-400 dark:text-slate-500">
            {summarizeNode(node)}
          </span>
        ) : (
          <span className="truncate">
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              &lt;{node.tagName}
            </span>
            {node.attrs.id && (
              <span className="text-red-700 dark:text-red-400">#{node.attrs.id}</span>
            )}
            {node.attrs.class && (
              <span className="text-blue-700 dark:text-blue-400">
                .{node.attrs.class.trim().split(/\s+/).slice(0, 2).join('.')}
              </span>
            )}
            <span className="font-semibold text-slate-900 dark:text-slate-100">&gt;</span>
          </span>
        )}
      </div>

      {hasChildren && expanded && (
        <div>
          {node.children.slice(0, 120).map((child) => (
            <DomTreeItem
              key={child.id}
              node={child}
              selectedNodeId={selectedNodeId}
              onSelectNode={onSelectNode}
              query={query}
            />
          ))}
          {node.children.length > 120 && (
            <div
              style={{ paddingLeft: `${Math.min(node.depth + 1, 10) * 12 + 24}px` }}
              className="py-1 font-mono text-[11px] text-slate-400"
            >
              +{node.children.length - 120} alt düğüm daha…
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const DomTreeExplorer: React.FC<DomTreeExplorerProps> = ({
  root,
  selectedNodeId,
  onSelectNode,
}) => {
  const [query, setQuery] = useState('');
  const trimmedQuery = useMemo(() => query.trim(), [query]);

  return (
    <div className="flex h-full flex-col">
      <div className="mb-3 flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800/60">
        <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Etiket, #id, .sınıf veya metin ara…"
          className="w-full bg-transparent text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100"
        />
      </div>
      <div className="flex-1 overflow-y-auto pr-1">
        <DomTreeItem
          node={root}
          selectedNodeId={selectedNodeId}
          onSelectNode={onSelectNode}
          query={trimmedQuery}
        />
      </div>
    </div>
  );
};
