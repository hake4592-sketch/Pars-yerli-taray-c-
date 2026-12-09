import React, { useState } from 'react';
import { ArrowUpRight, Loader2, Play } from 'lucide-react';
import type { BatchUrlSummary } from '../engine/types.ts';
import { SITE_CATALOG, SITE_CATEGORIES } from '../engine/siteCatalog.ts';

interface BatchAnalyzerViewProps {
  onOpenInBrowser: (url: string) => void;
}

const PRESET_LISTS: { label: string; urls: string[] }[] = SITE_CATEGORIES.map((cat) => ({
  label: cat.label,
  urls: SITE_CATALOG.filter((s) => s.category === cat.id)
    .slice(0, 8)
    .map((s) => s.url),
}));

export const BatchAnalyzerView: React.FC<BatchAnalyzerViewProps> = ({ onOpenInBrowser }) => {
  const [urlsText, setUrlsText] = useState(PRESET_LISTS[0].urls.join('\n'));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<BatchUrlSummary[]>([]);

  async function handleRunBatch() {
    const urls = urlsText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 8);

    if (urls.length === 0) {
      setError('Lütfen her satıra en az bir web adresi girin.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/batch-analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Toplu tarama başarısız oldu.');
      }
      setResults(data.results || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sunucu hatası oluştu.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-[1360px] space-y-6">
      <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
              Paralel Hızlı İnternet Analizi
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-400">
              Hiçbir dış arama motoru veya üçüncü taraf API kullanmadan, en fazla 8 adresi yerli sunucu üzerinden eşzamanlı çekin ve Wipstr Motoru ile milisaniyeler içinde ayrıştırın.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {PRESET_LISTS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => setUrlsText(preset.urls.join('\n'))}
                className="whitespace-nowrap rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-[1fr_auto]">
          <textarea
            rows={4}
            value={urlsText}
            onChange={(e) => setUrlsText(e.target.value)}
            placeholder="Her satıra bir URL yazın (örn. https://example.com)"
            className="w-full rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-900 focus:border-slate-400 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <div className="flex flex-col justify-between gap-3">
            <button
              type="button"
              disabled={loading}
              onClick={handleRunBatch}
              className="flex items-center justify-center gap-2 whitespace-nowrap rounded-md bg-red-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-red-800 disabled:opacity-60"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
              <span>{loading ? 'Taranıyor…' : 'Paralel Analiz Başlat'}</span>
            </button>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Maksimum 8 eşzamanlı hedef
            </div>
          </div>
        </div>

        {error && (
          <div className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </div>
        )}
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {results.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Henüz paralel tarama çalıştırılmadı
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Yukarıdaki adres listesini düzenleyip &ldquo;Paralel Analiz Başlat&rdquo; düğmesine tıklayın.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                  <th className="px-4 py-3 font-semibold">Hedef Adres &amp; Sayfa Başlığı</th>
                  <th className="px-3 py-3 text-right font-semibold">Durum</th>
                  <th className="px-3 py-3 text-right font-semibold">Ağ (ms)</th>
                  <th className="px-3 py-3 text-right font-semibold">Motor (ms)</th>
                  <th className="px-3 py-3 text-right font-semibold">Boyut</th>
                  <th className="px-3 py-3 text-right font-semibold">DOM Düğümü</th>
                  <th className="px-3 py-3 text-right font-semibold">İzleyici</th>
                  <th className="px-4 py-3 text-right font-semibold">İşlem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {results.map((row) => (
                  <tr
                    key={row.url}
                    className="transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  >
                    <td className="max-w-xs px-4 py-3">
                      <div className="truncate font-medium text-slate-900 dark:text-slate-100">
                        {row.title}
                      </div>
                      <div className="truncate font-mono text-[11px] text-slate-500">
                        {row.ok ? row.finalUrl : row.error}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums">
                      {row.ok ? (
                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                          {row.statusCode}
                        </span>
                      ) : (
                        <span className="font-semibold text-red-700 dark:text-red-400">HATA</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {row.networkMs.toFixed(1)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                      {row.engineMs.toFixed(2)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {(row.byteLength / 1024).toFixed(1)} KB
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {row.domNodeCount}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {row.trackerCount}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => onOpenInBrowser(row.finalUrl)}
                        className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <span>Aç</span>
                        <ArrowUpRight className="h-3 w-3" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
