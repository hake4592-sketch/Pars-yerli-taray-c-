import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Database,
  Download,
  Globe,
  Loader2,
  Radar,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  IndexDocumentSummary,
  SearchResponsePayload,
} from '../engine/searchEngine.ts';
import {
  BOOTSTRAP_SEED_URLS,
  SITE_CATALOG,
  SITE_CATEGORIES,
  type SiteCategoryId,
} from '../engine/siteCatalog.ts';

interface SearchEngineViewProps {
  initialQuery?: string;
  onOpenInBrowser: (url: string) => void;
}

interface CrawlPageOutcome {
  url: string;
  finalUrl: string;
  title: string;
  ok: boolean;
  error?: string;
  depth: number;
  wordCount: number;
  discoveredLinks: number;
  crawlMs: number;
}

interface CrawlReport {
  crawledCount: number;
  failedCount: number;
  totalCrawlMs: number;
  pages: CrawlPageOutcome[];
}

const CRAWL_PRESETS: { label: string; seeds: string[] }[] = [
  {
    label: `Tüm Popüler Siteler (${SITE_CATALOG.length})`,
    seeds: SITE_CATALOG.map((s) => s.url),
  },
  {
    label: 'Temel Seçki (20 Site)',
    seeds: BOOTSTRAP_SEED_URLS,
  },
  {
    label: 'Türkiye Haber & Resmi',
    seeds: SITE_CATALOG.filter((s) => s.category === 'turkiye-haber').map((s) => s.url),
  },
  {
    label: 'Bilgi, Video & Yazılım',
    seeds: SITE_CATALOG.filter(
      (s) => s.category === 'bilgi-egitim' || s.category === 'video-sosyal' || s.category === 'yazilim-yz'
    ).map((s) => s.url),
  },
];

const EXAMPLE_QUERIES: string[] = [
  'tarayıcılar',
  'youtube',
  'trendyol',
  'vikipedi',
  'github',
  'site:wipstr.yerli gizlilik',
];

export const SearchEngineView: React.FC<SearchEngineViewProps> = ({
  initialQuery = '',
  onOpenInBrowser,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [sourceFilter, setSourceFilter] = useState<'all' | 'canli-web' | 'yerel'>('all');
  const [domainFilter, setDomainFilter] = useState('');
  const [directoryCategory, setDirectoryCategory] = useState<'all' | SiteCategoryId>('all');
  const [searchData, setSearchData] = useState<SearchResponsePayload | null>(null);
  const [searching, setSearching] = useState(false);

  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const suggestContainerRef = useRef<HTMLDivElement | null>(null);

  const [indexDocs, setIndexDocs] = useState<IndexDocumentSummary[]>([]);
  const [domains, setDomains] = useState<string[]>([]);
  const [sideTab, setSideTab] = useState<'orumcek' | 'dizin'>('orumcek');

  const [seedInput, setSeedInput] = useState(CRAWL_PRESETS[0].seeds.join('\n'));
  const [maxPages, setMaxPages] = useState(8);
  const [maxDepth, setMaxDepth] = useState(1);
  const [sameDomainOnly, setSameDomainOnly] = useState(true);
  const [crawling, setCrawling] = useState(false);
  const [crawlError, setCrawlError] = useState<string | null>(null);
  const [crawlReport, setCrawlReport] = useState<CrawlReport | null>(null);

  const loadIndexStats = useCallback(async () => {
    try {
      const res = await fetch('/api/index');
      const data = await res.json();
      setIndexDocs(Array.isArray(data.documents) ? data.documents : []);
      setDomains(Array.isArray(data.domains) ? data.domains : []);
    } catch {
      // ignore
    }
  }, []);

  const runSearch = useCallback(
    async (
      qValue: string,
      src: 'all' | 'canli-web' | 'yerel',
      dom: string,
      forceLive = false
    ) => {
      setSearching(true);
      try {
        const params = new URLSearchParams({
          q: qValue,
          source: src,
          domain: dom,
          limit: '40',
        });
        if (forceLive) {
          params.set('live', '1');
        }
        const res = await fetch(`/api/search?${params.toString()}`);
        const data: SearchResponsePayload = await res.json();
        setSearchData(data);
        if (data.liveDiscovered && data.liveDiscovered > 0) {
          void loadIndexStats();
        }
      } catch {
        // Keep previous results on transient failure
      } finally {
        setSearching(false);
      }
    },
    [loadIndexStats]
  );

  useEffect(() => {
    setQuery(initialQuery);
    runSearch(initialQuery, sourceFilter, domainFilter);
    loadIndexStats();
  }, [initialQuery, runSearch, loadIndexStats]);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (
        suggestContainerRef.current &&
        !suggestContainerRef.current.contains(e.target as Node)
      ) {
        setShowSuggestions(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  async function handleQueryChange(val: string) {
    setQuery(val);
    const trimmed = val.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }
    try {
      const res = await fetch(`/api/suggest?q=${encodeURIComponent(trimmed)}`);
      const data = await res.json();
      const list = Array.isArray(data.suggestions) ? data.suggestions : [];
      setSuggestions(list);
      setShowSuggestions(list.length > 0);
    } catch {
      setSuggestions([]);
    }
  }

  function applySuggestion(word: string) {
    const parts = query.split(/\s+/);
    parts[parts.length - 1] = word;
    const next = parts.join(' ');
    setQuery(next);
    setShowSuggestions(false);
    runSearch(next, sourceFilter, domainFilter);
  }

  async function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    setShowSuggestions(false);
    await runSearch(query, sourceFilter, domainFilter);
  }

  async function handleStartCrawl() {
    const seeds = seedInput
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (seeds.length === 0) {
      setCrawlError('Lütfen her satıra en az bir başlangıç adresi girin.');
      return;
    }

    setCrawling(true);
    setCrawlError(null);
    try {
      const res = await fetch('/api/crawl', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seedUrls: seeds,
          maxPages,
          maxDepth,
          sameDomainOnly,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Tarama tamamlanamadı.');
      }
      setCrawlReport({
        crawledCount: data.crawledCount,
        failedCount: data.failedCount,
        totalCrawlMs: data.totalCrawlMs,
        pages: data.pages || [],
      });
      if (data.indexStats) {
        setIndexDocs(data.indexStats.documents || []);
        setDomains(data.indexStats.domains || []);
      }
      await runSearch(query, sourceFilter, domainFilter);
    } catch (err) {
      setCrawlError(err instanceof Error ? err.message : 'Örümcek bağlantısı kurulamadı.');
    } finally {
      setCrawling(false);
    }
  }

  async function handleClearExternalIndex() {
    try {
      const res = await fetch('/api/index', { method: 'DELETE' });
      const data = await res.json();
      if (data.stats) {
        setIndexDocs(data.stats.documents || []);
        setDomains(data.stats.domains || []);
      }
      setDomainFilter('');
      await runSearch(query, sourceFilter, '');
    } catch {
      // ignore
    }
  }

  return (
    <div className="mx-auto max-w-[1440px] space-y-5">
      {/* Wipstr Search Header & Query Form */}
      <section className="min-w-0 rounded-lg border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-baseline justify-between gap-2 sm:gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Wipstr Arama Motoru
            </h1>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              Dış arama motoru API&rsquo;si kullanmadan kendi ters dizini, Türkçe ek kökleyici, operatör çözücü (<code>site:</code>, <code>&quot;ifade&quot;</code>, <code>-hariç</code>) ve BM25 sıralama çekirdeği ile çalışır.
            </p>
          </div>
          {searchData && (
            <div className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
              <span>{searchData.totalDocs} dizinli sayfa</span>
              <span aria-hidden="true"> · </span>
              <span>{searchData.totalUniqueTerms} dizin terimi</span>
            </div>
          )}
        </div>

        <form onSubmit={handleSearchSubmit} className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
          <div ref={suggestContainerRef} className="relative min-w-0 w-full sm:flex-1">
            <div className="flex items-center gap-2.5 rounded-md border border-slate-300 bg-slate-50 px-3 py-2 focus-within:border-slate-900 sm:px-3.5 dark:border-slate-700 dark:bg-slate-950 dark:focus-within:border-slate-400">
              <Search className="h-4 w-4 shrink-0 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => handleQueryChange(e.target.value)}
                onFocus={() => {
                  if (suggestions.length > 0) setShowSuggestions(true);
                }}
                placeholder='Wipstr dizininde ara (örn. tarayıcılar, site:wipstr.yerli, "bm25", motor -izleyici)…'
                aria-label="Wipstr arama sorgusu"
                className="min-w-0 w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100"
              />
            </div>

            {showSuggestions && suggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-full z-20 mt-1 overflow-hidden rounded-md border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900">
                {suggestions.map((sug) => (
                  <button
                    key={sug}
                    type="button"
                    onClick={() => applySuggestion(sug)}
                    className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-xs text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Search className="h-3 w-3 shrink-0 text-slate-400" />
                    <span className="truncate">{sug}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex w-full shrink-0 items-center gap-2 sm:w-auto">
            <button
              type="submit"
              disabled={searching}
              className="flex h-10 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-md bg-red-700 px-5 text-sm font-semibold text-white transition-colors hover:bg-red-800 disabled:opacity-60 sm:flex-none"
            >
              {searching && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>Wipstr&rsquo;da Ara</span>
            </button>
            {query.trim().length >= 2 && (
              <button
                type="button"
                disabled={searching}
                onClick={() => {
                  setShowSuggestions(false);
                  void runSearch(query, sourceFilter === 'yerel' ? 'all' : sourceFilter, domainFilter, true);
                }}
                title="Canlı internetten taze sonuç keşfet ve dizine ekle"
                className="flex h-10 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                <Globe className="h-3.5 w-3.5 text-red-700 dark:text-red-400" />
                <span>Canlı Web&rsquo;den Getir</span>
              </button>
            )}
          </div>
        </form>

        {/* Example Queries */}
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
          <span className="font-medium text-slate-700 dark:text-slate-300">Örnek Sorgular:</span>
          {EXAMPLE_QUERIES.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => {
                setQuery(ex);
                setShowSuggestions(false);
                runSearch(ex, sourceFilter, domainFilter);
              }}
              className="whitespace-nowrap font-mono text-[11px] hover:text-red-700 hover:underline dark:hover:text-red-400"
            >
              {ex}
            </button>
          ))}
        </div>

        {/* Filter Controls & Query Timing */}
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-100 pt-3 sm:gap-3 dark:border-slate-800">
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
            <div className="no-scrollbar flex max-w-full items-center gap-1 overflow-x-auto rounded-md bg-slate-100 p-1 dark:bg-slate-800">
              {(
                [
                  { id: 'all', label: 'Tüm Dizin' },
                  { id: 'canli-web', label: 'Canlı Web' },
                  { id: 'yerel', label: 'Yerel Belgeler' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setSourceFilter(tab.id);
                    runSearch(query, tab.id, domainFilter);
                  }}
                  className={`shrink-0 whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                    sourceFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {domains.length > 0 && (
              <select
                value={domainFilter}
                onChange={(e) => {
                  const val = e.target.value;
                  setDomainFilter(val);
                  runSearch(query, sourceFilter, val);
                }}
                aria-label="Alan adına göre filtrele"
                className="h-8 max-w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <option value="">Tüm alan adları</option>
                {domains.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            )}
          </div>

          {searchData && (
            <div className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
              {searchData.totalMatches} eşleşme · {searchData.queryTimeMs.toFixed(2)} ms sorgu süresi
            </div>
          )}
        </div>
      </section>

      {/* Results & WipstrBot Crawler Split */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(350px,1fr)] lg:items-start lg:gap-5">
        {/* Search Results Column */}
        <section className="min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 sm:px-5 dark:border-slate-800">
            <h2 className="min-w-0 break-words font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              {query.trim() ? `"${query.trim()}" için Wipstr Sonuçları` : 'Dizinlenmiş Sayfalar'}
            </h2>
            {searchData &&
              (searchData.appliedOperators.site ||
                searchData.appliedOperators.phrases.length > 0 ||
                searchData.appliedOperators.excluded.length > 0) && (
                <div className="font-mono text-[11px] text-slate-500">
                  {searchData.appliedOperators.site && `site:${searchData.appliedOperators.site} `}
                  {searchData.appliedOperators.phrases.map((p) => `"${p}" `)}
                  {searchData.appliedOperators.excluded.map((x) => `-${x} `)}
                </div>
              )}
          </div>

          {searchData?.didYouMean && (
            <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700 sm:px-5 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
              Bunu mu aramak istediniz?{' '}
              <button
                type="button"
                onClick={() => {
                  const corrected = searchData.didYouMean!;
                  setQuery(corrected);
                  runSearch(corrected, sourceFilter, domainFilter);
                }}
                className="font-semibold text-red-700 underline hover:text-red-800 dark:text-red-400"
              >
                {searchData.didYouMean}
              </button>
            </div>
          )}

          {!searchData ? (
            <div className="space-y-4 p-4 sm:p-5">
              <div className="h-5 w-1/2 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-14 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800/70" />
              <div className="h-14 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800/70" />
            </div>
          ) : searchData.results.length === 0 ? (
            <div className="p-6 text-center sm:p-8">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Wipstr dizininde eşleşen sayfa bulunamadı
              </p>
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                Aşağıdaki WipstrBot Örümceği ile popüler internet sitelerini canlı tarayıp dizine ekleyebilir veya doğrudan başlatabilirsiniz.
              </p>
              <button
                type="button"
                disabled={crawling}
                onClick={handleStartCrawl}
                className="mt-4 inline-flex items-center gap-2 rounded-md bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-60"
              >
                {crawling ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Radar className="h-3.5 w-3.5" />}
                <span>Popüler Siteleri Canlı Tara &amp; Dizinle</span>
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {searchData.results.map((item) => (
                <article
                  key={item.url}
                  className="p-4 transition-colors hover:bg-slate-50/70 sm:p-5 dark:hover:bg-slate-800/30"
                >
                  <div className="flex min-w-0 items-center gap-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    <Globe className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span className="min-w-0 truncate">{item.url}</span>
                    <span aria-hidden="true">·</span>
                    <span className="shrink-0">
                      {item.sourceType === 'yerel' ? 'Yerel Belge' : 'Canlı Web'}
                    </span>
                  </div>

                  <div className="mt-1.5 flex flex-col gap-2 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
                    <button
                      type="button"
                      onClick={() => onOpenInBrowser(item.url)}
                      className="min-w-0 break-words text-left font-display text-base font-semibold text-blue-700 hover:text-red-700 hover:underline dark:text-blue-400 dark:hover:text-red-400"
                    >
                      {item.title}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenInBrowser(item.url)}
                      className="inline-flex shrink-0 self-start items-center gap-1 rounded border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 sm:self-auto dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <span>Tarayıcıda Aç</span>
                      <ArrowUpRight className="h-3 w-3" />
                    </button>
                  </div>

                  <p className="mt-1.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                    {item.snippetSegments.map((seg, i) =>
                      seg.highlight ? (
                        <mark
                          key={i}
                          className="rounded-sm bg-amber-200/70 px-0.5 font-semibold text-slate-900 dark:bg-amber-500/30 dark:text-amber-100"
                        >
                          {seg.text}
                        </mark>
                      ) : (
                        <React.Fragment key={i}>{seg.text}</React.Fragment>
                      )
                    )}
                  </p>

                  <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-red-700 dark:text-red-400">
                      Skor {item.score.toFixed(2)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>BM25 {item.scoreBreakdown.bm25.toFixed(2)}</span>
                    <span aria-hidden="true">·</span>
                    <span>Alan +{item.scoreBreakdown.fieldMatch.toFixed(2)}</span>
                    {item.scoreBreakdown.exactBoost > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Tam İfade +{item.scoreBreakdown.exactBoost.toFixed(2)}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{item.wordCount} kelime</span>
                    <span aria-hidden="true">·</span>
                    <span>{item.inLinkCount} iç atıf</span>
                    <span aria-hidden="true">·</span>
                    <span>{item.trackerCount} izleyici</span>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* WipstrBot Sovereign Web Crawler & Index Inspector */}
        <aside className="min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="no-scrollbar flex items-center gap-1 overflow-x-auto border-b border-slate-200 p-1.5 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setSideTab('orumcek')}
              className={`flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                sideTab === 'orumcek'
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
              }`}
            >
              <Radar className="h-3.5 w-3.5" />
              <span>WipstrBot Örümceği</span>
            </button>
            <button
              type="button"
              onClick={() => setSideTab('dizin')}
              className={`flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                sideTab === 'dizin'
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
              }`}
            >
              <Database className="h-3.5 w-3.5" />
              <span>Dizin ({indexDocs.length})</span>
            </button>
          </div>

          <div className="p-4">
            {sideTab === 'orumcek' ? (
              <div className="space-y-4">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Canlı Web&rsquo;den Tara ve Dizinle
                  </h3>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                    WipstrBot verilen başlangıç adreslerini ziyaret eder, Wipstr HTML5/DOM motoruyla ayrıştırır ve keşfettiği bağlantıları takip ederek kendi arama dizininizi büyütür.
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {CRAWL_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => setSeedInput(preset.seeds.join('\n'))}
                      className="whitespace-nowrap rounded border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                <div>
                  <label
                    htmlFor="wipstrbot-seeds"
                    className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Başlangıç Adresleri (her satıra bir URL)
                  </label>
                  <textarea
                    id="wipstrbot-seeds"
                    rows={3}
                    value={seedInput}
                    onChange={(e) => setSeedInput(e.target.value)}
                    className="w-full rounded-md border border-slate-200 bg-slate-50 p-2.5 font-mono text-xs text-slate-900 focus:border-slate-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="wipstrbot-max-pages"
                      className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Maksimum Sayfa
                    </label>
                    <select
                      id="wipstrbot-max-pages"
                      value={maxPages}
                      onChange={(e) => setMaxPages(Number(e.target.value))}
                      className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <option value={8}>8 sayfa</option>
                      <option value={16}>16 sayfa</option>
                      <option value={30}>30 sayfa</option>
                      <option value={50}>50 sayfa</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="wipstrbot-depth"
                      className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Bağlantı Derinliği
                    </label>
                    <select
                      id="wipstrbot-depth"
                      value={maxDepth}
                      onChange={(e) => setMaxDepth(Number(e.target.value))}
                      className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <option value={0}>0 (Yalnızca kök)</option>
                      <option value={1}>1 (Kök + bağlantılar)</option>
                      <option value={2}>2 (Derin tarama)</option>
                    </select>
                  </div>
                </div>

                <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={sameDomainOnly}
                    onChange={(e) => setSameDomainOnly(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 accent-red-700"
                  />
                  <span>Yalnızca aynı alan adı içindeki bağlantıları takip et</span>
                </label>

                <button
                  type="button"
                  disabled={crawling}
                  onClick={handleStartCrawl}
                  className="flex w-full items-center justify-center gap-2 rounded-md bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
                >
                  {crawling ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Radar className="h-4 w-4" />
                  )}
                  <span>{crawling ? 'WipstrBot Tarıyor…' : "Web'i Tara ve Dizinle"}</span>
                </button>

                {crawlError && (
                  <div className="rounded border border-red-200 bg-red-50 p-2.5 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                    {crawlError}
                  </div>
                )}

                {crawlReport && (
                  <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                    <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-400">
                      <span>
                        {crawlReport.crawledCount} başarılı · {crawlReport.failedCount} hata
                      </span>
                      <span>{crawlReport.totalCrawlMs.toFixed(0)} ms</span>
                    </div>
                    <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                      {crawlReport.pages.map((p, idx) => (
                        <div
                          key={`${p.url}-${idx}`}
                          className="rounded border border-slate-200 p-2 text-xs dark:border-slate-800"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                              {p.ok ? p.title : 'Hata'}
                            </span>
                            <span className="shrink-0 font-mono text-[10px] tabular-nums text-slate-500">
                              {p.ok ? `${p.wordCount} klm · ${p.crawlMs.toFixed(0)}ms` : 'ERR'}
                            </span>
                          </div>
                          <div className="mt-0.5 truncate font-mono text-[11px] text-slate-500">
                            {p.ok ? p.finalUrl : p.error}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-slate-600 dark:text-slate-400">
                    Açılan her sayfa dizine eklenir.
                  </div>
                  <div className="flex items-center gap-1.5">
                    <a
                      href="/api/index/export"
                      download="wipstr-dizin.json"
                      className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <Download className="h-3 w-3" />
                      <span>Dışa Aktar</span>
                    </a>
                    <button
                      type="button"
                      onClick={handleClearExternalIndex}
                      title="Dış web dizinini temizle"
                      className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Temizle</span>
                    </button>
                  </div>
                </div>

                <div className="max-h-[460px] divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {indexDocs.map((doc) => (
                    <div key={doc.url} className="p-2.5 text-xs">
                      <button
                        type="button"
                        onClick={() => onOpenInBrowser(doc.url)}
                        className="block w-full truncate text-left font-medium text-slate-900 hover:text-red-700 hover:underline dark:text-slate-100 dark:hover:text-red-400"
                      >
                        {doc.title}
                      </button>
                      <div className="mt-0.5 truncate font-mono text-[11px] text-slate-500">
                        {doc.url}
                      </div>
                      <div className="mt-1 font-mono text-[10px] tabular-nums text-slate-400">
                        {doc.wordCount} kelime · {doc.outLinkCount} çıkış · {doc.inLinkCount} atıf
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Categorized Global & Turkish Website Directory */}
      <section className="min-w-0 rounded-lg border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Web Siteleri Dizini ({SITE_CATALOG.length} Kayıtlı Site + Canlı Web Keşfi)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Türkiye ve dünyadan popüler siteleri tek dokunuşla Pars Tarayıcı&rsquo;da açın veya yukarıdaki arama çubuğuna istediğiniz herhangi bir kelime/site yazıp canlı web&rsquo;den getirin.
            </p>
          </div>
          <div className="no-scrollbar flex max-w-full items-center gap-1 overflow-x-auto rounded-md bg-slate-100 p-1 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setDirectoryCategory('all')}
              className={`shrink-0 whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                directoryCategory === 'all'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              Tümü ({SITE_CATALOG.length})
            </button>
            {SITE_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setDirectoryCategory(cat.id)}
                className={`shrink-0 whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  directoryCategory === cat.id
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {SITE_CATALOG.filter((s) =>
            directoryCategory === 'all' ? true : s.category === directoryCategory
          ).map((site) => (
            <button
              key={site.url}
              type="button"
              onClick={() => onOpenInBrowser(site.url)}
              className="group flex min-w-0 flex-col justify-between rounded-md border border-slate-200 p-3 text-left transition-colors hover:border-red-600 hover:bg-slate-50/70 dark:border-slate-800 dark:hover:border-red-500 dark:hover:bg-slate-800/40"
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="truncate font-display text-sm font-semibold text-slate-900 group-hover:text-red-700 dark:text-slate-100 dark:group-hover:text-red-400">
                  {site.title}
                </span>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-red-700 dark:group-hover:text-red-400" />
              </div>
              <div className="mt-1 line-clamp-2 text-xs text-slate-600 dark:text-slate-400">
                {site.summary}
              </div>
              <div className="mt-2 truncate font-mono text-[11px] text-slate-400">
                {site.url.replace(/^https?:\/\//, '')}
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
};
