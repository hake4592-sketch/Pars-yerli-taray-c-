import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ShieldCheck, XCircle } from 'lucide-react';
import type { EngineExecutionResult, ParsNode } from '../engine/types.ts';
import { DomTreeExplorer } from './DomTreeExplorer.tsx';

export type InspectorTab = 'ozet' | 'dom' | 'css' | 'baglantilar';

interface InspectorPanelProps {
  result: EngineExecutionResult;
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  selectedNodeId: number | null;
  onSelectNode: (nodeId: number) => void;
  onNavigate: (url: string) => void;
}

function findNodeById(root: ParsNode, id: number | null): ParsNode | null {
  if (id === null) return null;
  if (root.id === id) return root;
  for (const child of root.children) {
    const found = findNodeById(child, id);
    if (found) return found;
  }
  return null;
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  result,
  activeTab,
  onTabChange,
  selectedNodeId,
  onSelectNode,
  onNavigate,
}) => {
  const [linkFilter, setLinkFilter] = useState<'all' | 'internal' | 'external' | 'images' | 'resources'>('all');

  const selectedNode = useMemo(
    () => findNodeById(result.document, selectedNodeId),
    [result.document, selectedNodeId]
  );

  const { analysis, cssRules } = result;

  return (
    <aside className="flex h-full min-w-0 flex-col overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="no-scrollbar flex items-center gap-1 overflow-x-auto border-b border-slate-200 p-1.5 dark:border-slate-800">
        {(
          [
            { id: 'ozet', label: 'Özet & Hız' },
            { id: 'dom', label: 'DOM Ağacı' },
            { id: 'css', label: 'CSS & Kutu' },
            { id: 'baglantilar', label: 'Bağlantılar' },
          ] as { id: InspectorTab; label: string }[]
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => onTabChange(tab.id)}
            className={`flex-1 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
              activeTab === tab.id
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-3.5">
        {activeTab === 'ozet' && (
          <div className="space-y-4">
            {/* Metadata Summary */}
            <div>
              <h3 className="mb-2 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Sayfa Metaverisi
              </h3>
              <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
                <div>
                  <span className="font-medium text-slate-900 dark:text-slate-200">Başlık: </span>
                  <span>{analysis.title}</span>
                </div>
                {analysis.description && (
                  <div>
                    <span className="font-medium text-slate-900 dark:text-slate-200">Açıklama: </span>
                    <span>{analysis.description}</span>
                  </div>
                )}
                {analysis.baseHref && (
                  <div className="truncate">
                    <span className="font-medium text-slate-900 dark:text-slate-200">Taban (&lt;base&gt;): </span>
                    <span className="font-mono text-[11px]">{analysis.baseHref}</span>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1 font-mono text-[11px] tabular-nums text-slate-500">
                  <span>Dil: {analysis.lang}</span>
                  <span aria-hidden="true">·</span>
                  <span>Kodlama: {analysis.charset}</span>
                  <span aria-hidden="true">·</span>
                  <span>Görünüm: {result.viewportWidth}px</span>
                  <span aria-hidden="true">·</span>
                  <span>CSS Var: {analysis.cssVarCount}</span>
                  <span aria-hidden="true">·</span>
                  <span>HTML: {(analysis.htmlBytes / 1024).toFixed(1)} KB</span>
                  <span aria-hidden="true">·</span>
                  <span>Metin Oranı: %{analysis.textToHtmlRatio}</span>
                  <span aria-hidden="true">·</span>
                  <span>Okuma: ~{analysis.readingTimeMinutes} dk</span>
                </div>
              </div>
            </div>

            {/* Tracker Blocking */}
            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Yerli Gizlilik Kalkanı
                </h3>
                <span className="flex items-center gap-1 font-mono text-xs tabular-nums text-emerald-700 dark:text-emerald-400">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {analysis.blockedTrackers.length} izleyici durduruldu
                </span>
              </div>
              {analysis.blockedTrackers.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Kaynak HTML içinde bilinen üçüncü taraf izleyici betiği saptanmadı. Hiçbir harici JS yürütülmedi.
                </p>
              ) : (
                <ul className="space-y-1.5 text-xs">
                  {analysis.blockedTrackers.map((t, i) => (
                    <li
                      key={`${t.url}-${i}`}
                      className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-800/50"
                    >
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {t.trackerVendor}
                      </div>
                      <div className="truncate font-mono text-[11px] text-slate-500">{t.url}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Structural Diagnostics */}
            <div>
              <h3 className="mb-2 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Yapısal Denetim Bulguları
              </h3>
              <ul className="space-y-2">
                {analysis.diagnostics.map((d, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2 rounded-md border border-slate-200 p-2.5 text-xs dark:border-slate-800"
                  >
                    {d.level === 'ok' ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    ) : d.level === 'uyari' ? (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    ) : (
                      <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                    )}
                    <div>
                      <div className="font-medium text-slate-900 dark:text-slate-100">{d.title}</div>
                      <div className="mt-0.5 text-slate-600 dark:text-slate-400">{d.detail}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            {/* Heading Outline */}
            {analysis.headings.length > 0 && (
              <div>
                <h3 className="mb-2 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Başlık Hiyerarşisi ({analysis.headings.length})
                </h3>
                <ul className="space-y-1 text-xs">
                  {analysis.headings.slice(0, 20).map((h, i) => (
                    <li key={`${h.nodeId}-${i}`}>
                      <button
                        type="button"
                        onClick={() => onSelectNode(h.nodeId)}
                        className="flex w-full items-baseline gap-2 rounded px-1.5 py-1 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <span className="font-mono text-[11px] font-semibold text-red-700 dark:text-red-400">
                          H{h.level}
                        </span>
                        <span className="truncate text-slate-700 dark:text-slate-300">{h.text}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {activeTab === 'dom' && (
          <DomTreeExplorer
            root={result.document}
            selectedNodeId={selectedNodeId}
            onSelectNode={onSelectNode}
          />
        )}

        {activeTab === 'css' && (
          <div className="space-y-4">
            <div>
              <h3 className="mb-1.5 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Seçili Düğüm Stilleri &amp; Basamak (Cascade)
              </h3>
              {!selectedNode ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Hesaplanmış CSSOM stillerini, eşleşen kuralları ve CSS değişkenlerini görmek için DOM Ağacı veya sayfa içindeki bir öğeye tıklayın.
                </p>
              ) : (
                <div className="space-y-3">
                  <div className="rounded-md border border-slate-200 dark:border-slate-800">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs dark:border-slate-800 dark:bg-slate-800/60">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        &lt;{selectedNode.tagName}&gt;
                        {selectedNode.attrs?.id ? `#${selectedNode.attrs.id}` : ''}
                      </span>
                      <span className="text-slate-500">
                        {selectedNode.matchedRulesCount ?? 0} eşleşen kural
                      </span>
                    </div>
                    {selectedNode.computedStyle ? (
                      <div className="max-h-60 divide-y divide-slate-100 overflow-y-auto font-mono text-[11px] dark:divide-slate-800">
                        {Object.entries(selectedNode.computedStyle)
                          .filter(([prop]) => prop !== 'customVars')
                          .map(([prop, val]) => (
                            <div key={prop} className="flex justify-between gap-2 px-3 py-1.5">
                              <span className="text-slate-500">{prop}</span>
                              <span className="truncate text-slate-900 dark:text-slate-100">
                                {String(val)}
                              </span>
                            </div>
                          ))}
                      </div>
                    ) : (
                      <div className="p-3 text-xs text-slate-500">Metin düğümü stil mirası kullanır.</div>
                    )}
                  </div>

                  {/* Matched Cascade Trace */}
                  {selectedNode.matchedRules && selectedNode.matchedRules.length > 0 && (
                    <div>
                      <h4 className="mb-1.5 font-mono text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Eşleşen Seçiciler ({selectedNode.matchedRules.length})
                      </h4>
                      <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
                        {selectedNode.matchedRules.map((mr, i) => (
                          <div
                            key={i}
                            className="rounded border border-slate-200 bg-slate-50/70 p-2 font-mono text-[11px] dark:border-slate-800 dark:bg-slate-800/40"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate font-semibold text-red-700 dark:text-red-400">
                                {mr.selector}
                              </span>
                              <span className="shrink-0 text-slate-400">
                                [{mr.specificity.join(',')}] · {mr.source}
                              </span>
                            </div>
                            <div className="mt-1 truncate text-slate-600 dark:text-slate-300">
                              {mr.properties.join('; ')}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Active CSS Custom Variables */}
                  {selectedNode.computedStyle?.customVars &&
                    Object.keys(selectedNode.computedStyle.customVars).length > 0 && (
                      <div>
                        <h4 className="mb-1.5 font-mono text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          Miras Alınan CSS Değişkenleri ({Object.keys(selectedNode.computedStyle.customVars).length})
                        </h4>
                        <div className="divide-y divide-slate-100 rounded border border-slate-200 font-mono text-[11px] dark:divide-slate-800 dark:border-slate-800">
                          {Object.entries(selectedNode.computedStyle.customVars).map(([k, v]) => (
                            <div key={k} className="flex justify-between gap-2 px-2.5 py-1.5">
                              <span className="text-amber-700 dark:text-amber-400">{k}</span>
                              <span className="truncate text-slate-800 dark:text-slate-200">{v}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                </div>
              )}
            </div>

            <div>
              <h3 className="mb-2 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Ayrıştırılan CSSOM Kuralları ({cssRules.length})
              </h3>
              <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                {cssRules.slice(0, 80).map((rule) => (
                  <div
                    key={rule.id}
                    className="rounded border border-slate-200 p-2 font-mono text-[11px] dark:border-slate-800"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                        {rule.selectorText}
                      </span>
                      <span className="shrink-0 text-slate-400">
                        [{rule.specificity.join(',')}] · {rule.source}
                      </span>
                    </div>
                    <div className="mt-1 truncate text-slate-500">
                      {rule.declarations.map((d) => `${d.property}: ${d.value}`).join('; ')}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'baglantilar' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-1 rounded-md bg-slate-100 p-1 dark:bg-slate-800">
              {(
                [
                  { id: 'all', label: `Tümü (${analysis.links.length})` },
                  { id: 'internal', label: `İç (${analysis.internalLinkCount})` },
                  { id: 'external', label: `Dış (${analysis.externalLinkCount})` },
                  { id: 'images', label: `Görseller (${analysis.images.length})` },
                  { id: 'resources', label: `Kaynak (${analysis.resources.length})` },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setLinkFilter(f.id)}
                  className={`whitespace-nowrap rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                    linkFilter === f.id
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {linkFilter === 'images' ? (
              <div className="space-y-2">
                {analysis.images.length === 0 ? (
                  <p className="text-xs text-slate-500">Sayfada görsel etiketi bulunamadı.</p>
                ) : (
                  analysis.images.slice(0, 60).map((img, i) => (
                    <div
                      key={i}
                      className="rounded border border-slate-200 p-2 text-xs dark:border-slate-800"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                          {img.hasAlt ? img.alt : 'Alt metni eksik'}
                        </span>
                        <span className="font-mono text-[10px] text-slate-400">
                          {img.hasAlt ? 'ALT VAR' : 'ALT YOK'}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[11px] text-slate-500">
                        {img.resolvedUrl}
                      </div>
                    </div>
                  ))
                )}
              </div>
            ) : linkFilter === 'resources' ? (
              <div className="space-y-2">
                {analysis.resources.length === 0 ? (
                  <p className="text-xs text-slate-500">Harici script veya stil dosyası bulunamadı.</p>
                ) : (
                  analysis.resources.map((res, i) => (
                    <div
                      key={i}
                      className="rounded border border-slate-200 p-2 text-xs dark:border-slate-800"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-semibold uppercase text-slate-700 dark:text-slate-300">
                          {res.kind}
                        </span>
                        {res.isTracker && (
                          <span className="font-mono text-[11px] font-medium text-red-700 dark:text-red-400">
                            İzleyici ({res.trackerVendor})
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[11px] text-slate-500">
                        {res.url}
                      </div>
                    </div>
                  ))
                )}
              </div>
            ) : (
              <div className="space-y-1.5">
                {analysis.links
                  .filter((l) =>
                    linkFilter === 'all' ? true : l.kind === linkFilter
                  )
                  .slice(0, 100)
                  .map((link, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between gap-2 rounded border border-slate-200 px-2.5 py-2 text-xs dark:border-slate-800"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-slate-900 dark:text-slate-100">
                          {link.text}
                        </div>
                        <div className="truncate font-mono text-[11px] text-slate-500">
                          {link.resolvedUrl || link.href}
                        </div>
                      </div>
                      {link.kind !== 'blocked' && link.kind !== 'anchor' && (
                        <button
                          type="button"
                          onClick={() => onNavigate(link.resolvedUrl)}
                          className="shrink-0 rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          Aç
                        </button>
                      )}
                    </div>
                  ))}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
