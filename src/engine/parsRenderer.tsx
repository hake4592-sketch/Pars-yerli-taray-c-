import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  ExternalLink,
  FileText,
  ImageOff,
  Info,
  Play,
  Search,
} from 'lucide-react';
import { buildDomTree } from './domBuilder.ts';
import { resolveSafeUrl } from './fastAnalyzer.ts';
import { tokenizeHtml } from './htmlTokenizer.ts';
import {
  extractTdkData,
  extractYouTubeData,
  tryParseJsonPayload,
  unwrapRedirectWrapperUrl,
} from './siteAdapters.ts';
import type { ComputedStyle, LayoutBox, PageAnalysisReport, ParsNode } from './types.ts';

export interface NavigateOptions {
  method?: 'GET' | 'POST';
  formBody?: Record<string, string>;
}

interface ParsRendererProps {
  documentNode: ParsNode;
  baseUrl: string;
  selectedNodeId: number | null;
  findQuery?: string;
  analysis?: PageAnalysisReport;
  statusCode?: number;
  contentType?: string;
  rawText?: string;
  onSelectNode: (nodeId: number) => void;
  onNavigate: (url: string, options?: NavigateOptions) => void;
  onSearchInWipstr?: (query: string) => void;
  onOpenInteractive?: () => void;
}

const NON_RENDERED_TAGS = new Set([
  'head',
  'script',
  'style',
  'meta',
  'link',
  'title',
  'noscript',
  'template',
  'svg',
]);

function SafeImage({ src, alt }: { src: string; alt: string }) {
  const [triedProxy, setTriedProxy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setTriedProxy(false);
    setFailed(false);
  }, [src]);

  if (failed || !src) {
    return (
      <span className="my-2 flex items-center gap-2 rounded-md border border-slate-200 bg-slate-100 px-3 py-2 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
        <ImageOff className="h-4 w-4 shrink-0" />
        <span>{alt || 'Görsel yüklenemedi'}</span>
      </span>
    );
  }

  const canProxy = src.startsWith('http://') || src.startsWith('https://');
  const activeSrc = triedProxy && canProxy ? `/api/media?url=${encodeURIComponent(src)}` : src;

  return (
    <img
      src={activeSrc}
      alt={alt || 'Sayfa görseli'}
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => {
        if (!triedProxy && canProxy) {
          setTriedProxy(true);
        } else {
          setFailed(true);
        }
      }}
      className="my-2 max-h-80 max-w-full rounded-md border border-slate-200 object-contain dark:border-slate-700"
    />
  );
}

function parseColorRgba(color: string | undefined): { r: number; g: number; b: number; a: number } | null {
  if (!color) return null;
  const c = color.trim().toLowerCase();
  if (!c || c === 'transparent' || c === 'inherit' || c === 'none') return null;
  if (c === 'white') return { r: 255, g: 255, b: 255, a: 1 };
  if (c === 'black') return { r: 0, g: 0, b: 0, a: 1 };

  const hex3 = c.match(/^#([0-9a-f]{3})$/);
  if (hex3) {
    const h = hex3[1];
    return {
      r: Number.parseInt(h[0] + h[0], 16),
      g: Number.parseInt(h[1] + h[1], 16),
      b: Number.parseInt(h[2] + h[2], 16),
      a: 1,
    };
  }
  const hex6 = c.match(/^#([0-9a-f]{6})/);
  if (hex6) {
    const h = hex6[1];
    return {
      r: Number.parseInt(h.slice(0, 2), 16),
      g: Number.parseInt(h.slice(2, 4), 16),
      b: Number.parseInt(h.slice(4, 6), 16),
      a: 1,
    };
  }
  const rgb = c.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/);
  if (rgb) {
    return {
      r: Number.parseInt(rgb[1], 10),
      g: Number.parseInt(rgb[2], 10),
      b: Number.parseInt(rgb[3], 10),
      a: rgb[4] !== undefined ? Number.parseFloat(rgb[4]) : 1,
    };
  }
  const rgbSpace = c.match(/^rgba?\(\s*(\d+)\s+(\d+)\s+(\d+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/);
  if (rgbSpace) {
    let alpha = 1;
    if (rgbSpace[4] !== undefined) {
      alpha = rgbSpace[4].endsWith('%')
        ? Number.parseFloat(rgbSpace[4]) / 100
        : Number.parseFloat(rgbSpace[4]);
    }
    return {
      r: Number.parseInt(rgbSpace[1], 10),
      g: Number.parseInt(rgbSpace[2], 10),
      b: Number.parseInt(rgbSpace[3], 10),
      a: Number.isNaN(alpha) ? 1 : alpha,
    };
  }
  return null;
}

function colorLuminance(rgba: { r: number; g: number; b: number }): number {
  return 0.299 * rgba.r + 0.587 * rgba.g + 0.114 * rgba.b;
}

function computeEffectiveBgDark(cs: ComputedStyle | undefined, parentBgDark: boolean): boolean {
  const bg = parseColorRgba(cs?.backgroundColor);
  if (!bg || bg.a < 0.45) return parentBgDark;
  return colorLuminance(bg) < 135;
}

function toInlineReactStyle(
  cs: ComputedStyle | undefined,
  tagName: string,
  effectiveBgDark: boolean
): React.CSSProperties {
  if (!cs) return {};
  const style: React.CSSProperties = {};
  if (cs.color && cs.color !== 'inherit') {
    const fg = parseColorRgba(cs.color);
    const isVeryLight = fg ? colorLuminance(fg) > 205 : false;
    if (!isVeryLight || effectiveBgDark) {
      style.color = cs.color;
    }
  }
  if (cs.backgroundColor && cs.backgroundColor !== 'transparent') {
    style.backgroundColor = cs.backgroundColor;
  }
  if (cs.fontSize) style.fontSize = cs.fontSize;
  if (cs.fontWeight) style.fontWeight = cs.fontWeight as React.CSSProperties['fontWeight'];
  if (cs.fontStyle && cs.fontStyle !== 'normal') {
    style.fontStyle = cs.fontStyle as React.CSSProperties['fontStyle'];
  }
  if (cs.textDecoration && cs.textDecoration !== 'none') {
    style.textDecoration = cs.textDecoration;
  }
  if (cs.textAlign) style.textAlign = cs.textAlign as React.CSSProperties['textAlign'];
  if (cs.textTransform && cs.textTransform !== 'none') {
    style.textTransform = cs.textTransform as React.CSSProperties['textTransform'];
  }
  if (cs.letterSpacing && cs.letterSpacing !== 'normal') {
    style.letterSpacing = cs.letterSpacing;
  }
  if (cs.marginTop && cs.marginTop !== '0px') style.marginTop = cs.marginTop;
  if (cs.marginRight && cs.marginRight !== '0px') style.marginRight = cs.marginRight;
  if (cs.marginBottom && cs.marginBottom !== '0px') style.marginBottom = cs.marginBottom;
  if (cs.marginLeft && cs.marginLeft !== '0px') style.marginLeft = cs.marginLeft;
  if (cs.paddingTop && cs.paddingTop !== '0px') style.paddingTop = cs.paddingTop;
  if (cs.paddingRight && cs.paddingRight !== '0px') style.paddingRight = cs.paddingRight;
  if (cs.paddingBottom && cs.paddingBottom !== '0px') style.paddingBottom = cs.paddingBottom;
  if (cs.paddingLeft && cs.paddingLeft !== '0px') style.paddingLeft = cs.paddingLeft;
  if (cs.maxWidth && cs.maxWidth !== 'none') style.maxWidth = cs.maxWidth;
  if (cs.borderRadius && cs.borderRadius !== '0px') style.borderRadius = cs.borderRadius;
  if (cs.borderWidth && cs.borderWidth !== '0px' && cs.borderColor !== 'transparent') {
    style.border = `${cs.borderWidth} solid ${cs.borderColor}`;
  }
  if (cs.opacity && cs.opacity !== '1') {
    const num = Number.parseFloat(cs.opacity);
    if (!Number.isNaN(num)) style.opacity = num;
  }
  if (cs.display === 'flex' || cs.display === 'inline-flex') {
    style.display = cs.display;
    style.flexDirection = (cs.flexDirection || 'row') as React.CSSProperties['flexDirection'];
    style.justifyContent = cs.justifyContent;
    style.alignItems = cs.alignItems;
    style.flexWrap = (cs.flexWrap || 'wrap') as React.CSSProperties['flexWrap'];
    if (cs.gap && cs.gap !== '0px') style.gap = cs.gap;
  } else if (cs.display === 'grid' || cs.display === 'inline-grid') {
    style.display = cs.display;
    if (cs.gridTemplateColumns && cs.gridTemplateColumns !== 'none') {
      style.gridTemplateColumns = cs.gridTemplateColumns;
    }
    if (cs.gap && cs.gap !== '0px') style.gap = cs.gap;
  }
  if (tagName === 'pre' || tagName === 'code' || tagName === 'kbd') {
    style.fontFamily = 'var(--font-mono)';
  }
  return style;
}

export function renderHighlightedText(text: string, findQuery: string): React.ReactNode {
  const q = findQuery.trim();
  if (q.length < 2) return text;
  const lowerText = text.toLocaleLowerCase('tr-TR');
  const lowerQ = q.toLocaleLowerCase('tr-TR');
  if (!lowerText.includes(lowerQ)) return text;

  const parts: React.ReactNode[] = [];
  let cursor = 0;
  let idx = lowerText.indexOf(lowerQ, cursor);
  let key = 0;
  while (idx !== -1) {
    if (idx > cursor) {
      parts.push(text.slice(cursor, idx));
    }
    parts.push(
      <mark
        key={key++}
        className="rounded-sm bg-amber-300/80 px-0.5 text-slate-900 dark:bg-amber-500/40 dark:text-amber-100"
      >
        {text.slice(idx, idx + q.length)}
      </mark>
    );
    cursor = idx + q.length;
    idx = lowerText.indexOf(lowerQ, cursor);
  }
  if (cursor < text.length) {
    parts.push(text.slice(cursor));
  }
  return parts;
}

function collectNodeText(node: ParsNode): string {
  if (node.nodeType === 'text') return node.textContent;
  if (node.nodeType !== 'element') {
    return node.children.map(collectNodeText).join('');
  }
  if (NON_RENDERED_TAGS.has(node.tagName)) return '';
  return node.children.map(collectNodeText).join('');
}

function hasVisibleTextOrImage(node: ParsNode): boolean {
  if (node.nodeType === 'text') return node.textContent.trim().length > 0;
  if (node.nodeType !== 'element') return node.children.some(hasVisibleTextOrImage);
  if (NON_RENDERED_TAGS.has(node.tagName)) return false;
  if (node.tagName === 'img') return true;
  return node.children.some(hasVisibleTextOrImage);
}

const TABLE_CONTAINER_TAGS = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr', 'colgroup']);

const YouTubeInteractiveView: React.FC<{
  rawText: string;
  baseUrl: string;
  onNavigate: (url: string, options?: NavigateOptions) => void;
}> = ({ rawText, baseUrl, onNavigate }) => {
  const ytData = extractYouTubeData(rawText, baseUrl);
  const [searchInput, setSearchInput] = useState(ytData?.query || '');
  const [embedVideoId, setEmbedVideoId] = useState<string | null>(null);

  useEffect(() => {
    setSearchInput(ytData?.query || '');
    setEmbedVideoId(null);
  }, [baseUrl, ytData?.query]);

  if (!ytData) return null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-700 dark:bg-slate-800/50">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('https://www.youtube.com')}
            className="flex items-center gap-1.5 rounded bg-red-700 px-2.5 py-1 font-display text-xs font-bold text-white hover:bg-red-800"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>YouTube</span>
          </button>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Pars Yerel Video Ayrıştırıcısı
          </span>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const q = searchInput.trim();
            if (!q) return;
            onNavigate(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`);
          }}
          className="flex min-w-0 w-full flex-1 items-center gap-2 sm:w-auto sm:min-w-[240px] sm:max-w-md"
        >
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="YouTube'da video veya kanal ara…"
            aria-label="YouTube araması"
            className="min-w-0 w-full rounded border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-red-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <button
            type="submit"
            className="inline-flex shrink-0 items-center gap-1 rounded bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
          >
            <Search className="h-3.5 w-3.5" />
            <span>Ara</span>
          </button>
        </form>
      </div>

      {ytData.mode === 'watch' && ytData.currentVideo && (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
          {embedVideoId === ytData.currentVideo.videoId ? (
            <div className="aspect-video w-full bg-black">
              <iframe
                src={`https://www.youtube-nocookie.com/embed/${ytData.currentVideo.videoId}?autoplay=1`}
                title={ytData.currentVideo.title}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="h-full w-full border-0"
              />
            </div>
          ) : (
            <div className="relative flex aspect-video max-h-96 w-full flex-col items-center justify-center overflow-hidden bg-slate-950">
              <img
                src={`/api/media?url=${encodeURIComponent(`https://i.ytimg.com/vi/${ytData.currentVideo.videoId}/hqdefault.jpg`)}`}
                alt={ytData.currentVideo.title}
                className="h-full w-full object-cover opacity-75"
              />
              <button
                type="button"
                onClick={() => setEmbedVideoId(ytData.currentVideo!.videoId)}
                className="absolute inline-flex items-center gap-2 rounded-md bg-red-700 px-5 py-2.5 text-sm font-semibold text-white shadow-lg transition-colors hover:bg-red-800"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>Videoyu Oynat</span>
              </button>
            </div>
          )}
          <div className="space-y-2 p-4">
            <h1 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              {ytData.currentVideo.title}
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              {ytData.currentVideo.channelName && (
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {ytData.currentVideo.channelName}
                </span>
              )}
              {ytData.currentVideo.viewCount && <span>· {ytData.currentVideo.viewCount}</span>}
              {ytData.currentVideo.dateText && <span>· {ytData.currentVideo.dateText}</span>}
            </div>
            {ytData.currentVideo.description && (
              <p className="whitespace-pre-line rounded border border-slate-100 bg-slate-50 p-3 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                {ytData.currentVideo.description}
              </p>
            )}
          </div>
        </div>
      )}

      {ytData.videos.length > 0 ? (
        <div>
          <h2 className="mb-2.5 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            {ytData.mode === 'watch'
              ? 'Önerilen Videolar'
              : ytData.query
              ? `"${ytData.query}" için Videolar (${ytData.videos.length})`
              : `Öne Çıkan Videolar (${ytData.videos.length})`}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {ytData.videos.map((v) => (
              <button
                key={v.videoId}
                type="button"
                onClick={() => onNavigate(`https://www.youtube.com/watch?v=${v.videoId}`)}
                className="group flex flex-col overflow-hidden rounded-md border border-slate-200 bg-white text-left transition-colors hover:border-red-600 dark:border-slate-700 dark:bg-slate-900"
              >
                <div className="relative aspect-video w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
                  <img
                    src={`/api/media?url=${encodeURIComponent(v.thumbnailUrl)}`}
                    alt={v.title}
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                  {v.lengthText && (
                    <span className="absolute right-1.5 bottom-1.5 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-white">
                      {v.lengthText}
                    </span>
                  )}
                </div>
                <div className="flex flex-1 flex-col justify-between p-2.5">
                  <div className="line-clamp-2 text-xs font-semibold text-slate-900 group-hover:text-red-700 dark:text-slate-100 dark:group-hover:text-red-400">
                    {v.title}
                  </div>
                  <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {v.channelName && <div className="truncate font-medium">{v.channelName}</div>}
                    {(v.viewCount || v.publishedTime) && (
                      <div className="truncate">
                        {[v.viewCount, v.publishedTime].filter(Boolean).join(' · ')}
                      </div>
                    )}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="rounded-md border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-300">
          YouTube ana sayfası kişiselleştirme gerektirdiği için video listesi döndürmedi. Yukarıdaki YouTube arama kutusunu kullanarak doğrudan video arayabilir ve izleyebilirsiniz.
        </div>
      )}
    </div>
  );
};

const TdkDictionaryView: React.FC<{
  rawText: string;
  baseUrl: string;
  onNavigate: (url: string, options?: NavigateOptions) => void;
}> = ({ rawText, baseUrl, onNavigate }) => {
  const tdkData = extractTdkData(rawText, baseUrl);
  const [word, setWord] = useState(tdkData?.query || '');

  useEffect(() => {
    setWord(tdkData?.query || '');
  }, [baseUrl, tdkData?.query]);

  if (!tdkData) return null;

  return (
    <div className="space-y-4">
      <div className="rounded-md border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/50">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-slate-100">
            <BookOpen className="h-4 w-4 text-red-700 dark:text-red-400" />
            <span>TDK Güncel Türkçe Sözlük</span>
          </div>
          <span className="font-mono text-[11px] text-slate-500">sozluk.gov.tr</span>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const q = word.trim().toLocaleLowerCase('tr-TR');
            if (!q) return;
            onNavigate(`https://sozluk.gov.tr/gts?ara=${encodeURIComponent(q)}`);
          }}
          className="mt-3 flex flex-wrap items-center gap-2"
        >
          <input
            type="text"
            value={word}
            onChange={(e) => setWord(e.target.value)}
            placeholder="TDK sözlüğünde kelime ara (örn. bilgisayar, tarayıcı, bilim)…"
            aria-label="TDK kelime arama"
            className="min-w-0 w-full flex-1 rounded border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-red-600 focus:outline-none sm:min-w-[220px] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <button
            type="submit"
            className="rounded bg-red-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-red-800"
          >
            Sözlükte Ara
          </button>
        </form>
        <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span>Örnekler:</span>
          {['türkiye', 'tarayıcı', 'bilgisayar', 'zeka', 'özgün'].map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => onNavigate(`https://sozluk.gov.tr/gts?ara=${encodeURIComponent(sample)}`)}
              className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-700 hover:border-red-600 hover:text-red-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              {sample}
            </button>
          ))}
        </div>
      </div>

      {tdkData.notFound ? (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          &ldquo;{tdkData.query}&rdquo; kelimesi TDK Güncel Türkçe Sözlük veritabanında bulunamadı.
        </div>
      ) : tdkData.entries.length > 0 ? (
        <div className="space-y-4">
          {tdkData.entries.map((entry, idx) => (
            <div
              key={`${entry.madde}-${idx}`}
              className="space-y-3 rounded-md border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-2 dark:border-slate-800">
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
                  {entry.madde}
                </h2>
                <div className="flex flex-wrap gap-2 text-xs text-slate-500">
                  {entry.telaffuz && <span>Okunuş: {entry.telaffuz}</span>}
                  {entry.lisan && <span>Köken: {entry.lisan}</span>}
                </div>
              </div>

              {entry.anlamlarListe && entry.anlamlarListe.length > 0 && (
                <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-800 dark:text-slate-200">
                  {entry.anlamlarListe.map((meaning, mIdx) => (
                    <li key={mIdx}>
                      <div>
                        {meaning.ozelliklerListe && meaning.ozelliklerListe.length > 0 && (
                          <span className="mr-1.5 font-mono text-[11px] font-semibold italic text-red-700 dark:text-red-400">
                            {meaning.ozelliklerListe.map((o) => o.tam_adi).filter(Boolean).join(', ')}
                          </span>
                        )}
                        <span>{meaning.anlam}</span>
                      </div>
                      {meaning.orneklerListe && meaning.orneklerListe.length > 0 && (
                        <div className="mt-1 space-y-1 border-l-2 border-slate-200 pl-3 text-xs italic text-slate-600 dark:border-slate-700 dark:text-slate-400">
                          {meaning.orneklerListe.map((ex, eIdx) => (
                            <div key={eIdx}>
                              &ldquo;{ex.ornek}&rdquo;
                              {ex.yazar?.[0]?.tam_adi && (
                                <span className="ml-1 font-medium not-italic">
                                  — {ex.yazar[0].tam_adi}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              )}

              {entry.atasozu && entry.atasozu.length > 0 && (
                <div className="border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800">
                  <div className="mb-1 font-semibold text-slate-700 dark:text-slate-300">
                    Atasözleri ve Deyimler
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {entry.atasozu.slice(0, 10).map((a, aIdx) =>
                      a.madde ? (
                        <button
                          key={aIdx}
                          type="button"
                          onClick={() => onNavigate(`https://sozluk.gov.tr/gts?ara=${encodeURIComponent(a.madde!)}`)}
                          className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-700 hover:border-red-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                        >
                          {a.madde}
                        </button>
                      ) : null
                    )}
                  </div>
                </div>
              )}

              {entry.birlesikler && (
                <div className="border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800">
                  <div className="mb-1 font-semibold text-slate-700 dark:text-slate-300">
                    Birleşik Kelimeler
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {entry.birlesikler
                      .split(',')
                      .map((w) => w.trim())
                      .filter(Boolean)
                      .slice(0, 14)
                      .map((compound) => (
                        <button
                          key={compound}
                          type="button"
                          onClick={() => onNavigate(`https://sozluk.gov.tr/gts?ara=${encodeURIComponent(compound)}`)}
                          className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-700 hover:border-red-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                        >
                          {compound}
                        </button>
                      ))}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
};

export const ParsDocumentRenderer: React.FC<ParsRendererProps> = ({
  documentNode,
  baseUrl,
  selectedNodeId,
  findQuery = '',
  analysis,
  statusCode,
  contentType = '',
  rawText = '',
  onSelectNode,
  onNavigate,
  onSearchInWipstr,
  onOpenInteractive,
}) => {
  const [fallbackQuery, setFallbackQuery] = useState('');
  const [siteSearchQuery, setSiteSearchQuery] = useState('');

  useEffect(() => {
    setSiteSearchQuery('');
    try {
      const u = new URL(baseUrl);
      const q = u.searchParams.get('q') || '';
      if (q) setFallbackQuery(q);
    } catch {
      // ignore
    }
  }, [baseUrl]);

  const noscriptDom = useMemo(() => {
    if (!analysis?.noscriptHtml || (analysis.wordCount ?? 0) >= 60) return null;
    try {
      const { tokens } = tokenizeHtml(analysis.noscriptHtml);
      return buildDomTree(tokens).document;
    } catch {
      return null;
    }
  }, [analysis?.noscriptHtml, analysis?.wordCount]);

  // 1. TDK Live Dictionary Adapter
  const tdkData = rawText ? extractTdkData(rawText, baseUrl) : null;
  if (tdkData?.isTdk) {
    return <TdkDictionaryView rawText={rawText} baseUrl={baseUrl} onNavigate={onNavigate} />;
  }

  // 2. YouTube Native Data Adapter
  const ytData = rawText ? extractYouTubeData(rawText, baseUrl) : null;
  if (ytData && (ytData.videos.length > 0 || ytData.mode === 'watch' || baseUrl.includes('youtube.com'))) {
    return <YouTubeInteractiveView rawText={rawText} baseUrl={baseUrl} onNavigate={onNavigate} />;
  }

  // 3. Structured Non-HTML / JSON-in-HTML Payload Rendering
  const ctLower = contentType.toLowerCase();
  const parsedJsonBody = rawText ? tryParseJsonPayload(rawText) : null;
  const isStructuredNonHtml =
    Boolean(parsedJsonBody) ||
    (ctLower.length > 0 &&
      !/html|xhtml/i.test(ctLower) &&
      /json|xml|rss|atom|text\/plain|javascript|ecmascript|csv/i.test(ctLower));

  if (isStructuredNonHtml && rawText) {
    let formatted = parsedJsonBody || rawText;
    let formatLabel = 'Düz Metin / Yapılandırılmış Belge';
    if (parsedJsonBody || ctLower.includes('json')) {
      formatLabel = 'JSON Veri Yanıtı';
    } else if (ctLower.includes('xml') || ctLower.includes('rss') || ctLower.includes('atom')) {
      formatLabel = 'XML / RSS Akış Belgesi';
    }
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200">
          <span className="flex items-center gap-2 font-medium">
            <FileText className="h-4 w-4 text-slate-500" />
            {formatLabel}
          </span>
          <span className="font-mono text-[11px] text-slate-500">{contentType || 'application/json'}</span>
        </div>
        <pre className="max-h-[600px] overflow-auto rounded-md border border-slate-200 bg-slate-50 p-4 font-mono text-xs leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
          {formatted}
        </pre>
      </div>
    );
  }

  const isGoogleJsGate =
    baseUrl.includes('google.') &&
    (baseUrl.includes('/httpservice/retry/enablejs') ||
      rawText.includes("JavaScript'i etkinleştirin") ||
      rawText.includes('enablejs'));

  function renderChildren(
    children: ParsNode[],
    options: {
      stripWhitespaceText?: boolean;
      allowedTags?: Set<string>;
      insideAnchor?: boolean;
      insideParagraph?: boolean;
      effectiveBgDark?: boolean;
      insideTable?: boolean;
      insideTableSection?: boolean;
      insideTableRow?: boolean;
    } = {}
  ): React.ReactNode {
    const {
      stripWhitespaceText = false,
      allowedTags,
      insideAnchor = false,
      insideParagraph = false,
      effectiveBgDark = false,
      insideTable = false,
      insideTableSection = false,
      insideTableRow = false,
    } = options;
    return children
      .filter((child) => {
        if (child.nodeType === 'comment') return false;
        if (child.nodeType === 'text') {
          if (allowedTags) return false;
          if (stripWhitespaceText && !child.textContent.trim()) return false;
          return true;
        }
        if (child.nodeType === 'element' && allowedTags) {
          return allowedTags.has(child.tagName);
        }
        return true;
      })
      .map((child) => (
        <React.Fragment key={child.id}>
          {renderNode(child, {
            insideAnchor,
            insideParagraph,
            effectiveBgDark,
            insideTable,
            insideTableSection,
            insideTableRow,
          })}
        </React.Fragment>
      ));
  }

  function renderNode(
    node: ParsNode,
    ctx: {
      insideAnchor?: boolean;
      insideParagraph?: boolean;
      effectiveBgDark?: boolean;
      insideTable?: boolean;
      insideTableSection?: boolean;
      insideTableRow?: boolean;
    } = {}
  ): React.ReactNode {
    if (node.nodeType === 'comment') return null;

    if (node.nodeType === 'text') {
      return renderHighlightedText(node.textContent, findQuery);
    }

    if (node.nodeType === 'document') {
      return (
        <div className="space-y-2">
          {renderChildren(node.children, { stripWhitespaceText: true, effectiveBgDark: false })}
        </div>
      );
    }

    const tag = node.tagName;
    if (NON_RENDERED_TAGS.has(tag)) return null;
    if (node.computedStyle?.display === 'none') return null;
    if ('hidden' in node.attrs) return null;
    if (node.attrs['aria-hidden'] === 'true' && ['span', 'i', 'div'].includes(tag) && node.children.length === 0) {
      return null;
    }

    const nextBgDark = computeEffectiveBgDark(node.computedStyle, Boolean(ctx.effectiveBgDark));
    const isSelected = selectedNodeId === node.id;
    const highlightClass = isSelected ? 'ring-2 ring-red-600/70 rounded-sm' : '';
    const customStyle = toInlineReactStyle(node.computedStyle, tag, nextBgDark);

    if (tag === 'br') return <br />;
    if (tag === 'hr') return <hr className="my-4 border-slate-200 dark:border-slate-700" />;

    if (tag === 'picture') {
      let sourceSrc = '';
      for (const child of node.children) {
        if (child.nodeType === 'element' && child.tagName === 'source' && child.attrs.srcset) {
          sourceSrc = child.attrs.srcset.split(',')[0]?.trim().split(/\s+/)[0] || '';
          if (sourceSrc) break;
        }
      }
      const imgChild = node.children.find((c) => c.nodeType === 'element' && c.tagName === 'img');
      if (imgChild && imgChild.nodeType === 'element') {
        const rawSrc = (imgChild.attrs.src || '').trim();
        const chosen = rawSrc && !rawSrc.startsWith('data:image/gif') ? rawSrc : sourceSrc || rawSrc;
        const safe = resolveSafeUrl(chosen, baseUrl);
        if (safe.safe) {
          return <SafeImage src={safe.resolved} alt={imgChild.attrs.alt || ''} />;
        }
      }
    }

    if (tag === 'img') {
      const rawSrc = (node.attrs.src || '').trim();
      const isPlaceholder =
        !rawSrc ||
        rawSrc.startsWith('data:image/gif') ||
        rawSrc.startsWith('data:image/svg') ||
        rawSrc.includes('blank.') ||
        rawSrc.includes('placeholder');
      const lazySrc = (
        node.attrs['data-src'] ||
        node.attrs['data-lazy-src'] ||
        node.attrs['data-original'] ||
        node.attrs['data-lazy'] ||
        ''
      ).trim();
      const srcsetVal = node.attrs.srcset || node.attrs['data-srcset'] || '';
      const srcsetFirst = srcsetVal ? srcsetVal.split(',')[0]?.trim().split(/\s+/)[0] || '' : '';
      const chosenSrc = !isPlaceholder ? rawSrc : (lazySrc || srcsetFirst || rawSrc);
      const safe = resolveSafeUrl(chosenSrc, baseUrl);
      if (!safe.safe) return null;
      return <SafeImage src={safe.resolved} alt={node.attrs.alt || ''} />;
    }

    if (tag === 'video' || tag === 'audio') {
      let mediaSrc = node.attrs.src || node.attrs['data-src'] || '';
      if (!mediaSrc) {
        const sourceChild = node.children.find(
          (c) => c.nodeType === 'element' && c.tagName === 'source' && (c.attrs.src || c.attrs['data-src'])
        );
        if (sourceChild && sourceChild.nodeType === 'element') {
          mediaSrc = sourceChild.attrs.src || sourceChild.attrs['data-src'] || '';
        }
      }
      const safe = resolveSafeUrl(mediaSrc, baseUrl);
      if (safe.safe && safe.resolved.startsWith('http')) {
        if (tag === 'audio') {
          return (
            <div className="my-3 rounded-md border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/40">
              <audio controls preload="metadata" src={safe.resolved} className="w-full" />
            </div>
          );
        }
        return (
          <div className="my-3 space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/40">
            <video
              controls
              playsInline
              preload="metadata"
              src={safe.resolved}
              className="max-h-96 w-full rounded bg-black"
            />
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="truncate font-mono">{safe.resolved}</span>
              <button
                type="button"
                onClick={() => onNavigate(safe.resolved)}
                className="shrink-0 rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
              >
                Medya Adresini Aç
              </button>
            </div>
          </div>
        );
      }
      return (
        <div className="my-3 flex items-center justify-between gap-3 rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300">
          <span className="truncate">
            {tag === 'video' ? 'Video Oynatıcı' : 'Ses Oynatıcı'}
            {node.attrs.title ? `: ${node.attrs.title}` : ''}
          </span>
        </div>
      );
    }

    if (tag === 'iframe') {
      const mediaSrc = node.attrs.src || node.attrs['data-src'] || '';
      const safe = resolveSafeUrl(mediaSrc, baseUrl);
      return (
        <div className="my-3 flex items-center justify-between gap-3 rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300">
          <span className="truncate">
            Harici Gömülü Çerçeve (Pars Güvenlik Koruması)
            {node.attrs.title ? `: ${node.attrs.title}` : ''}
          </span>
          {safe.safe && safe.resolved.startsWith('http') && (
            <button
              type="button"
              onClick={() => onNavigate(safe.resolved)}
              className="shrink-0 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
            >
              Adresi Aç
            </button>
          )}
        </div>
      );
    }

    const safeDomId = node.attrs.id ? `wipstr-doc-${node.attrs.id.replace(/[^a-zA-Z0-9_-]/g, '')}` : undefined;

    if (tag === 'a') {
      const href = node.attrs.href || '';
      const safe = resolveSafeUrl(href, baseUrl);
      const finalResolved = safe.safe && safe.resolved ? unwrapRedirectWrapperUrl(safe.resolved) : '';
      const hasBodyContent = hasVisibleTextOrImage(node);
      const fallbackText = !hasBodyContent ? (node.attrs['aria-label'] || node.attrs.title || '') : '';
      const linkChildren = renderChildren(node.children, {
        insideAnchor: true,
        insideParagraph: ctx.insideParagraph,
        effectiveBgDark: nextBgDark,
      });

      if (ctx.insideAnchor) {
        return <span className={highlightClass}>{linkChildren}</span>;
      }

      if (!hasBodyContent && !fallbackText) {
        return null;
      }

      return (
        <a
          id={safeDomId}
          href={finalResolved || '#'}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!finalResolved) return;
            if (finalResolved.startsWith('#')) {
              const targetId = `wipstr-doc-${finalResolved.slice(1).replace(/[^a-zA-Z0-9_-]/g, '')}`;
              document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              return;
            }
            onNavigate(finalResolved);
          }}
          title={finalResolved || 'Güvenlik nedeniyle engellenen bağlantı'}
          className={`inline font-medium text-blue-700 underline decoration-blue-400/60 underline-offset-2 hover:text-red-700 dark:text-blue-400 dark:hover:text-red-400 ${highlightClass}`}
        >
          {hasBodyContent ? linkChildren : fallbackText}
          {finalResolved.startsWith('http') && (
            <ExternalLink className="ml-0.5 inline h-3 w-3 opacity-60" />
          )}
        </a>
      );
    }

    if (tag === 'table') {
      const tableSegments: React.ReactNode[] = [];
      let pendingDirectRows: ParsNode[] = [];
      const flushDirectRows = (keySeed: number | string) => {
        if (pendingDirectRows.length === 0) return;
        const rows = pendingDirectRows;
        pendingDirectRows = [];
        tableSegments.push(
          <tbody key={`auto-tbody-${keySeed}`} className="divide-y divide-slate-200 dark:divide-slate-700">
            {rows.map((row) => (
              <React.Fragment key={row.id}>
                {renderNode(row, {
                  insideAnchor: ctx.insideAnchor,
                  insideParagraph: false,
                  effectiveBgDark: nextBgDark,
                  insideTable: true,
                  insideTableSection: true,
                })}
              </React.Fragment>
            ))}
          </tbody>
        );
      };

      for (const child of node.children) {
        if (child.nodeType !== 'element') continue;
        if (child.tagName === 'tr') {
          pendingDirectRows.push(child);
        } else if (child.tagName === 'thead' || child.tagName === 'tbody' || child.tagName === 'tfoot') {
          flushDirectRows(child.id);
          tableSegments.push(
            <React.Fragment key={child.id}>
              {renderNode(child, {
                insideAnchor: ctx.insideAnchor,
                insideParagraph: false,
                effectiveBgDark: nextBgDark,
                insideTable: true,
              })}
            </React.Fragment>
          );
        }
      }
      flushDirectRows('end');

      return (
        <div className="my-4 overflow-x-auto rounded-md border border-slate-200 dark:border-slate-700">
          <table className="w-full border-collapse text-left text-sm">{tableSegments}</table>
        </div>
      );
    }
    if (tag === 'thead') {
      if (!ctx.insideTable) return null;
      return (
        <thead className="bg-slate-100 dark:bg-slate-800">
          {renderChildren(node.children, {
            stripWhitespaceText: true,
            allowedTags: new Set(['tr']),
            insideAnchor: ctx.insideAnchor,
            insideParagraph: false,
            effectiveBgDark: true,
            insideTable: true,
            insideTableSection: true,
          })}
        </thead>
      );
    }
    if (tag === 'tbody') {
      if (!ctx.insideTable) return null;
      return (
        <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
          {renderChildren(node.children, {
            stripWhitespaceText: true,
            allowedTags: new Set(['tr']),
            insideAnchor: ctx.insideAnchor,
            insideParagraph: false,
            effectiveBgDark: nextBgDark,
            insideTable: true,
            insideTableSection: true,
          })}
        </tbody>
      );
    }
    if (tag === 'tfoot') {
      if (!ctx.insideTable) return null;
      return (
        <tfoot>
          {renderChildren(node.children, {
            stripWhitespaceText: true,
            allowedTags: new Set(['tr']),
            insideAnchor: ctx.insideAnchor,
            insideParagraph: false,
            effectiveBgDark: nextBgDark,
            insideTable: true,
            insideTableSection: true,
          })}
        </tfoot>
      );
    }
    if (tag === 'tr') {
      if (!ctx.insideTableSection) {
        return (
          <div className="flex flex-wrap gap-2 py-1">
            {renderChildren(node.children, {
              stripWhitespaceText: true,
              insideAnchor: ctx.insideAnchor,
              effectiveBgDark: nextBgDark,
            })}
          </div>
        );
      }
      return (
        <tr className="border-b border-slate-200 dark:border-slate-700">
          {renderChildren(node.children, {
            stripWhitespaceText: true,
            allowedTags: new Set(['th', 'td']),
            insideAnchor: ctx.insideAnchor,
            insideParagraph: false,
            effectiveBgDark: nextBgDark,
            insideTable: true,
            insideTableSection: true,
            insideTableRow: true,
          })}
        </tr>
      );
    }
    if (tag === 'colgroup' || tag === 'col' || tag === 'caption') {
      return null;
    }

    if (tag === 'select') {
      const options: { value: string; label: string; selected: boolean }[] = [];
      for (const child of node.children) {
        if (child.nodeType !== 'element') continue;
        if (child.tagName === 'option') {
          const label = collectNodeText(child).replace(/\s+/g, ' ').trim();
          const val = child.attrs.value ?? label;
          options.push({ value: val, label: label || val, selected: 'selected' in child.attrs });
        } else if (child.tagName === 'optgroup') {
          for (const sub of child.children) {
            if (sub.nodeType === 'element' && sub.tagName === 'option') {
              const label = collectNodeText(sub).replace(/\s+/g, ' ').trim();
              const val = sub.attrs.value ?? label;
              options.push({ value: val, label: label || val, selected: 'selected' in sub.attrs });
            }
          }
        }
      }
      const defaultSelected = options.find((o) => o.selected)?.value ?? options[0]?.value ?? '';
      return (
        <select
          id={safeDomId}
          name={node.attrs.name || undefined}
          defaultValue={defaultSelected}
          aria-label={node.attrs['aria-label'] || node.attrs.name || 'Seçim'}
          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-slate-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        >
          {options.map((opt, idx) => (
            <option key={`${opt.value}-${idx}`} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      );
    }

    if (tag === 'textarea') {
      const initialText = collectNodeText(node);
      const rows = Number.parseInt(node.attrs.rows || '3', 10);
      return (
        <textarea
          id={safeDomId}
          name={node.attrs.name || undefined}
          rows={Number.isNaN(rows) ? 3 : Math.min(Math.max(rows, 2), 10)}
          defaultValue={initialText}
          placeholder={node.attrs.placeholder || ''}
          aria-label={node.attrs['aria-label'] || node.attrs.placeholder || node.attrs.name || 'Metin alanı'}
          className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        />
      );
    }

    const children = renderChildren(node.children, {
      stripWhitespaceText: tag === 'ul' || tag === 'ol' || TABLE_CONTAINER_TAGS.has(tag),
      insideAnchor: ctx.insideAnchor,
      insideParagraph: tag === 'p' ? true : ctx.insideParagraph,
      effectiveBgDark: nextBgDark,
    });

    if (tag === 'th') {
      if (!ctx.insideTableRow) {
        return <span className="px-2 py-1 font-semibold text-slate-900 dark:text-slate-100">{children}</span>;
      }
      return <th className="px-3 py-2 font-semibold text-slate-900 dark:text-slate-100">{children}</th>;
    }
    if (tag === 'td') {
      if (!ctx.insideTableRow) {
        return <span className="px-2 py-1 text-slate-700 dark:text-slate-300">{children}</span>;
      }
      return <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{children}</td>;
    }

    if (tag === 'h1') {
      return (
        <h1
          id={safeDomId}
          onClick={(e) => { e.stopPropagation(); onSelectNode(node.id); }}
          style={customStyle}
          className={`font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 ${highlightClass}`}
        >
          {children}
        </h1>
      );
    }
    if (tag === 'h2') {
      return (
        <h2
          id={safeDomId}
          onClick={(e) => { e.stopPropagation(); onSelectNode(node.id); }}
          style={customStyle}
          className={`font-display text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100 ${highlightClass}`}
        >
          {children}
        </h2>
      );
    }
    if (tag === 'h3' || tag === 'h4' || tag === 'h5' || tag === 'h6') {
      return (
        <h3
          id={safeDomId}
          onClick={(e) => { e.stopPropagation(); onSelectNode(node.id); }}
          style={customStyle}
          className={`font-display text-lg font-semibold text-slate-900 dark:text-slate-100 ${highlightClass}`}
        >
          {children}
        </h3>
      );
    }

    if (tag === 'p') {
      const hasBlockChild = node.children.some(
        (c) =>
          c.nodeType === 'element' &&
          ['div', 'p', 'ul', 'ol', 'table', 'pre', 'blockquote', 'section', 'article', 'details', 'form'].includes(c.tagName)
      );
      if (ctx.insideParagraph || hasBlockChild) {
        return (
          <div
            onClick={(e) => { e.stopPropagation(); onSelectNode(node.id); }}
            style={customStyle}
            className={`my-2 text-[15px] leading-relaxed text-slate-800 dark:text-slate-200 ${highlightClass}`}
          >
            {children}
          </div>
        );
      }
      return (
        <p
          onClick={(e) => { e.stopPropagation(); onSelectNode(node.id); }}
          style={customStyle}
          className={`text-[15px] leading-relaxed text-slate-800 dark:text-slate-200 ${highlightClass}`}
        >
          {children}
        </p>
      );
    }

    if (tag === 'ul') {
      return (
        <ul
          onClick={(e) => { e.stopPropagation(); onSelectNode(node.id); }}
          style={customStyle}
          className={`my-2 list-disc space-y-1.5 pl-6 text-[15px] text-slate-800 dark:text-slate-200 ${highlightClass}`}
        >
          {children}
        </ul>
      );
    }
    if (tag === 'ol') {
      return (
        <ol
          onClick={(e) => { e.stopPropagation(); onSelectNode(node.id); }}
          style={customStyle}
          className={`my-2 list-decimal space-y-1.5 pl-6 text-[15px] text-slate-800 dark:text-slate-200 ${highlightClass}`}
        >
          {children}
        </ol>
      );
    }
    if (tag === 'li') {
      return (
        <li onClick={(e) => { e.stopPropagation(); onSelectNode(node.id); }} className={highlightClass}>
          {children}
        </li>
      );
    }

    if (tag === 'dl') return <dl className="my-3 space-y-2">{children}</dl>;
    if (tag === 'dt') return <dt className="font-semibold text-slate-900 dark:text-slate-100">{children}</dt>;
    if (tag === 'dd') return <dd className="pl-4 text-sm text-slate-700 dark:text-slate-300">{children}</dd>;

    if (tag === 'details') {
      return (
        <details className="my-3 rounded-md border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800/50">
          {children}
        </details>
      );
    }
    if (tag === 'summary') {
      return <summary className="cursor-pointer font-semibold text-slate-900 dark:text-slate-100">{children}</summary>;
    }

    if (tag === 'figure') return <figure className="my-3">{children}</figure>;
    if (tag === 'figcaption') {
      return <figcaption className="mt-1 text-xs text-slate-500 dark:text-slate-400">{children}</figcaption>;
    }

    if (tag === 'blockquote') {
      return (
        <blockquote
          onClick={(e) => { e.stopPropagation(); onSelectNode(node.id); }}
          style={customStyle}
          className={`my-3 rounded-md border border-slate-200 bg-slate-50 px-4 py-3 text-[15px] italic text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300 ${highlightClass}`}
        >
          {children}
        </blockquote>
      );
    }

    if (tag === 'pre') {
      return (
        <pre
          onClick={(e) => { e.stopPropagation(); onSelectNode(node.id); }}
          style={customStyle}
          className={`my-3 overflow-x-auto rounded-md border border-slate-200 bg-slate-100 p-3 font-mono text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 ${highlightClass}`}
        >
          {children}
        </pre>
      );
    }
    if (tag === 'code' || tag === 'kbd') {
      return (
        <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[13px] text-slate-900 dark:bg-slate-800 dark:text-slate-100">
          {children}
        </code>
      );
    }

    if (tag === 'strong' || tag === 'b') {
      return <strong className="font-semibold text-slate-900 dark:text-slate-100">{children}</strong>;
    }
    if (tag === 'em' || tag === 'i') return <em className="italic">{children}</em>;
    if (tag === 'mark') return <mark className="rounded-sm bg-amber-200/80 px-0.5 text-slate-900">{children}</mark>;
    if (tag === 'del' || tag === 's') return <del className="line-through opacity-75">{children}</del>;
    if (tag === 'sup') return <sup className="text-[11px]">{children}</sup>;
    if (tag === 'sub') return <sub className="text-[11px]">{children}</sub>;
    if (tag === 'abbr') {
      return <abbr title={node.attrs.title || ''} className="underline decoration-dotted">{children}</abbr>;
    }

    if (tag === 'form') {
      const formMethod = (node.attrs.method || 'get').toLowerCase() === 'post' ? 'POST' : 'GET';
      return (
        <form
          id={safeDomId}
          onSubmit={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLElement | null;
            const overrideAction = submitter?.getAttribute('data-formaction');
            const overrideMethod = submitter?.getAttribute('data-formmethod')?.toUpperCase();
            const effectiveMethod: 'GET' | 'POST' = overrideMethod === 'POST' ? 'POST' : overrideMethod === 'GET' ? 'GET' : formMethod;
            const action = overrideAction || node.attrs.action || baseUrl;
            const safe = resolveSafeUrl(action, baseUrl);
            if (!safe.safe || !safe.resolved || safe.resolved.startsWith('#')) return;
            try {
              const formData = new FormData(e.currentTarget, submitter || undefined);
              if (
                effectiveMethod === 'POST' &&
                safe.resolved.includes('html.duckduckgo.com/html')
              ) {
                const targetUrl = new URL(safe.resolved);
                for (const [k, v] of formData.entries()) {
                  if (typeof v === 'string' && v.trim()) {
                    targetUrl.searchParams.set(k, v);
                  }
                }
                onNavigate(targetUrl.toString());
                return;
              }
              if (effectiveMethod === 'POST') {
                const formBody: Record<string, string> = {};
                for (const [k, v] of formData.entries()) {
                  if (typeof v === 'string') {
                    formBody[k] = v;
                  }
                }
                onNavigate(safe.resolved, { method: 'POST', formBody });
                return;
              }

              const targetUrl = new URL(safe.resolved);
              for (const [k, v] of formData.entries()) {
                if (typeof v === 'string' && v.trim()) {
                  targetUrl.searchParams.set(k, v);
                }
              }
              onNavigate(targetUrl.toString());
            } catch {
              // ignore invalid form action
            }
          }}
          style={customStyle}
          className={`my-2 flex flex-wrap items-center gap-2 ${highlightClass}`}
        >
          {children}
        </form>
      );
    }

    if (tag === 'input') {
      const inputType = (node.attrs.type || 'text').toLowerCase();
      if (inputType === 'hidden') {
        return <input type="hidden" name={node.attrs.name || ''} value={node.attrs.value || ''} />;
      }
      if (inputType === 'submit' || inputType === 'button' || inputType === 'reset' || inputType === 'image') {
        return (
          <button
            type={inputType === 'button' ? 'button' : inputType === 'reset' ? 'reset' : 'submit'}
            name={node.attrs.name || undefined}
            value={node.attrs.value || undefined}
            data-formaction={node.attrs.formaction || undefined}
            data-formmethod={node.attrs.formmethod || undefined}
            className="rounded border border-slate-300 bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            {node.attrs.value || node.attrs.alt || node.attrs['aria-label'] || 'Gönder'}
          </button>
        );
      }
      if (inputType === 'checkbox' || inputType === 'radio') {
        return (
          <input
            type={inputType}
            name={node.attrs.name || undefined}
            value={node.attrs.value || 'on'}
            defaultChecked={'checked' in node.attrs}
            aria-label={node.attrs['aria-label'] || node.attrs.name || inputType}
            className="h-3.5 w-3.5 accent-red-700"
          />
        );
      }
      const allowedInputTypes = new Set(['search', 'email', 'url', 'password', 'number', 'date', 'tel']);
      return (
        <input
          type={allowedInputTypes.has(inputType) ? inputType : 'text'}
          name={node.attrs.name || undefined}
          defaultValue={node.attrs.value || ''}
          placeholder={node.attrs.placeholder || ''}
          aria-label={node.attrs['aria-label'] || node.attrs.placeholder || node.attrs.name || 'Giriş'}
          className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        />
      );
    }

    if (tag === 'button') {
      const btnType = (node.attrs.type || 'submit').toLowerCase() === 'button' ? 'button' : 'submit';
      const dataTarget = node.attrs['data-href'] || node.attrs.href || '';
      const hasBodyContent = hasVisibleTextOrImage(node);
      const labelFallback = !hasBodyContent ? (node.attrs['aria-label'] || node.attrs.title || '') : '';
      return (
        <button
          type={btnType}
          name={node.attrs.name || undefined}
          value={node.attrs.value || undefined}
          data-formaction={node.attrs.formaction || undefined}
          data-formmethod={node.attrs.formmethod || undefined}
          onClick={(e) => {
            if (dataTarget) {
              const safe = resolveSafeUrl(dataTarget, baseUrl);
              if (safe.safe && safe.resolved.startsWith('http')) {
                e.preventDefault();
                e.stopPropagation();
                onNavigate(safe.resolved);
                return;
              }
            }
            if (btnType === 'button') {
              e.stopPropagation();
              onSelectNode(node.id);
            }
          }}
          style={customStyle}
          className={`inline-flex items-center gap-1 rounded border border-slate-300 bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 ${highlightClass}`}
        >
          {hasBodyContent ? children : labelFallback || 'Düğme'}
        </button>
      );
    }

    if (tag === 'label') {
      return <label className="text-xs font-medium text-slate-700 dark:text-slate-300">{children}</label>;
    }

    const isBlock =
      node.computedStyle?.display === 'block' ||
      node.computedStyle?.display === 'flex' ||
      node.computedStyle?.display === 'grid' ||
      ['body', 'main', 'section', 'article', 'header', 'footer', 'nav', 'aside', 'div'].includes(tag);

    if (isBlock && !ctx.insideParagraph) {
      return (
        <div
          id={safeDomId}
          onClick={(e) => { e.stopPropagation(); onSelectNode(node.id); }}
          style={customStyle}
          className={highlightClass}
        >
          {children}
        </div>
      );
    }

    return (
      <span
        id={safeDomId}
        onClick={(e) => { e.stopPropagation(); onSelectNode(node.id); }}
        style={customStyle}
        className={highlightClass}
      >
        {children}
      </span>
    );
  }

  const showSummaryCard =
    Boolean(analysis) &&
    ((typeof statusCode === 'number' && statusCode >= 400) ||
      Boolean(analysis?.renderNotice) ||
      (analysis ? analysis.wordCount < 45 : false));

  const quickLinks = analysis
    ? Array.from(
        new Map(
          analysis.links
            .filter(
              (l) =>
                l.kind !== 'blocked' &&
                (l.resolvedUrl.startsWith('http://') || l.resolvedUrl.startsWith('https://')) &&
                l.text.trim().length > 1
            )
            .map((l) => [unwrapRedirectWrapperUrl(l.resolvedUrl), { ...l, resolvedUrl: unwrapRedirectWrapperUrl(l.resolvedUrl) }])
        ).values()
      ).slice(0, 14)
    : [];

  return (
    <div className="pars-rendered-root min-w-0 max-w-full space-y-4 overflow-x-hidden">
      {isGoogleJsGate && (
        <div className="space-y-3 rounded-md border border-amber-200 bg-amber-50 p-4 dark:border-amber-900/60 dark:bg-amber-950/30">
          <div className="text-xs font-semibold text-amber-950 dark:text-amber-100">
            Google Arama sonuç sayfası harici JavaScript zorunluluğu döndürdü
          </div>
          <p className="text-xs text-amber-900 dark:text-amber-200">
            Pars Tarayıcı güvenliğiniz için harici Google JavaScript&rsquo;ini çalıştırmaz. Aynı aramayı çalışan HTML arama motoru veya Wipstr dizini üzerinden hemen gerçekleştirebilirsiniz:
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const q = fallbackQuery.trim();
              if (!q) return;
              onNavigate(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`);
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <input
              type="text"
              value={fallbackQuery}
              onChange={(e) => setFallbackQuery(e.target.value)}
              placeholder="Web'de aramak istediğiniz kelimeyi yazın…"
              className="min-w-0 w-full flex-1 rounded border border-amber-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:outline-none sm:min-w-[220px] dark:border-amber-800 dark:bg-slate-950 dark:text-slate-100"
            />
            <button
              type="submit"
              className="rounded bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800"
            >
              Canlı Web&rsquo;de Ara
            </button>
            {onSearchInWipstr && (
              <button
                type="button"
                onClick={() => onSearchInWipstr(fallbackQuery.trim())}
                className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                Wipstr&rsquo;da Ara
              </button>
            )}
          </form>
        </div>
      )}

      {analysis?.metaRefreshUrl && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          <span className="min-w-0 truncate">
            Sayfa otomatik yönlendirme içeriyor: <span className="font-mono">{analysis.metaRefreshUrl}</span>
          </span>
          <button
            type="button"
            onClick={() => onNavigate(analysis.metaRefreshUrl!)}
            className="inline-flex shrink-0 items-center gap-1 rounded bg-amber-700 px-3 py-1 font-medium text-white hover:bg-amber-800"
          >
            Hedefe Git
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {showSummaryCard && analysis && !isGoogleJsGate && (
        <div className="space-y-3 rounded-md border border-slate-200 bg-slate-50/90 p-3.5 sm:p-4 dark:border-slate-700 dark:bg-slate-800/40">
          <div className="flex flex-wrap items-start justify-between gap-3 text-xs text-slate-700 dark:text-slate-300">
            <div className="flex min-w-0 w-full flex-1 items-start gap-2.5 sm:min-w-[240px]">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-red-700 dark:text-red-400" />
              <div className="space-y-1">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  {typeof statusCode === 'number' && statusCode >= 400
                    ? `Sunucu HTTP ${statusCode} yanıtı verdi`
                    : 'Sayfa Meta Özeti & Çıkarılan İçerik'}
                </div>
                <p className="leading-relaxed text-slate-600 dark:text-slate-400">
                  {analysis.renderNotice ||
                    'Bu sayfada metin yoğunluğu düşük olduğundan Pars Motoru başlık, OpenGraph, JSON-LD verileri ve bağlantıları özetledi.'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onOpenInteractive && baseUrl.startsWith('http') && (
                <button
                  type="button"
                  onClick={onOpenInteractive}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-red-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-red-800"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  <span>Etkileşimli Modda Çalıştır</span>
                </button>
              )}
              {baseUrl.startsWith('http') && (
                <a
                  href={baseUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <span>Yeni Sekmede Aç</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          </div>

          {analysis.siteSearchTemplate && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const q = siteSearchQuery.trim();
                if (!q || !analysis.siteSearchTemplate) return;
                onNavigate(analysis.siteSearchTemplate.replace('{query}', encodeURIComponent(q)));
              }}
              className="flex flex-wrap items-center gap-2 rounded border border-slate-200 bg-white p-2.5 dark:border-slate-700 dark:bg-slate-900"
            >
              <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <input
                type="text"
                value={siteSearchQuery}
                onChange={(e) => setSiteSearchQuery(e.target.value)}
                placeholder="Bu site içinde doğrudan ara…"
                aria-label="Site içi arama"
                className="min-w-0 w-full flex-1 bg-transparent text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none sm:min-w-[180px] dark:text-slate-100"
              />
              <button
                type="submit"
                className="shrink-0 rounded bg-slate-900 px-3 py-1 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
              >
                Site İçi Ara
              </button>
            </form>
          )}

          {(analysis.ogTitle || analysis.ogDescription || analysis.description || analysis.ogImage) && (
            <div className="rounded border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
              {analysis.ogImage && (
                <div className="mb-2 max-w-sm">
                  <SafeImage src={analysis.ogImage} alt={analysis.ogTitle || analysis.title} />
                </div>
              )}
              <div className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                {analysis.ogTitle || analysis.title}
              </div>
              {(analysis.ogDescription || analysis.description) && (
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {analysis.ogDescription || analysis.description}
                </p>
              )}
            </div>
          )}

          {analysis.extractedItems && analysis.extractedItems.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold text-slate-500">
                Yapılandırılmış Sayfa İçeriği ({analysis.extractedItems.length} öğe)
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {analysis.extractedItems.slice(0, 12).map((item, idx) => (
                  <div
                    key={`${item.title}-${idx}`}
                    className="flex flex-col justify-between gap-2 rounded border border-slate-200 bg-white p-3 text-xs dark:border-slate-700 dark:bg-slate-900"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] text-red-700 dark:text-red-400">
                          {item.kind === 'urun'
                            ? 'Ürün'
                            : item.kind === 'haber'
                            ? 'İçerik'
                            : item.kind === 'soru'
                            ? 'SSS'
                            : 'Öğe'}
                        </span>
                        {item.price && (
                          <span className="font-mono text-[11px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                            {item.price}
                          </span>
                        )}
                      </div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {item.url ? (
                          <button
                            type="button"
                            onClick={() => onNavigate(item.url!)}
                            className="text-left text-blue-700 hover:text-red-700 hover:underline dark:text-blue-400 dark:hover:text-red-400"
                          >
                            {item.title}
                          </button>
                        ) : (
                          item.title
                        )}
                      </div>
                      {item.subtitle && (
                        <p className="line-clamp-3 text-slate-600 dark:text-slate-400">
                          {item.subtitle}
                        </p>
                      )}
                    </div>
                    {item.url && (
                      <button
                        type="button"
                        onClick={() => onNavigate(item.url!)}
                        className="inline-flex w-fit items-center gap-1 font-mono text-[11px] text-slate-600 hover:text-red-700 dark:text-slate-400"
                      >
                        <span>Sayfayı Aç</span>
                        <ArrowUpRight className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {analysis.jsonLdSummaries && analysis.jsonLdSummaries.length > 0 && (
            <div className="grid gap-2 sm:grid-cols-2">
              {analysis.jsonLdSummaries.map((item, idx) => (
                <div
                  key={idx}
                  className="rounded border border-slate-200 bg-white p-2.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                >
                  <div className="font-mono text-[10px] uppercase tracking-wide text-red-700 dark:text-red-400">
                    {item.type}
                  </div>
                  {item.headline && (
                    <div className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                      {item.headline}
                    </div>
                  )}
                  {item.description && (
                    <p className="mt-0.5 line-clamp-3 text-slate-600 dark:text-slate-400">
                      {item.description}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}

          {quickLinks.length > 0 && (
            <div>
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Sayfada Tespit Edilen Bağlantılar ({analysis.links.length})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {quickLinks.map((lnk, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => onNavigate(lnk.resolvedUrl)}
                    title={lnk.resolvedUrl}
                    className="inline-flex max-w-full items-center gap-1 truncate rounded border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 hover:border-red-600 hover:text-red-700 sm:max-w-[240px] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:text-red-400"
                  >
                    <span className="truncate">{lnk.text.slice(0, 40)}</span>
                    <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-60" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {renderNode(documentNode)}

      {noscriptDom && (
        <div className="rounded-md border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/30">
          <div className="mb-2 text-[11px] font-semibold text-slate-500">
            Betiksiz Yedek İçerik (&lt;noscript&gt;)
          </div>
          {renderNode(noscriptDom)}
        </div>
      )}
    </div>
  );
};

export const LayoutPaintBlueprint: React.FC<{
  box: LayoutBox;
  viewportWidth: number;
  selectedNodeId: number | null;
  onSelectNode: (nodeId: number) => void;
}> = ({ box, viewportWidth, selectedNodeId, onSelectNode }) => {
  const flatBoxes: LayoutBox[] = [];
  function collect(b: LayoutBox, depth: number) {
    if (depth > 6 || flatBoxes.length > 140) return;
    if (b.tagName !== '#document') flatBoxes.push(b);
    for (const c of b.children) collect(c, depth + 1);
  }
  collect(box, 0);

  const canvasHeight = Math.min(Math.max(280, box.height), 920);
  const scaleX = 100 / Math.max(viewportWidth, 320);

  const boxColor = (type: LayoutBox['boxType']) => {
    if (type === 'flex') return 'border-blue-500/80 bg-blue-500/10';
    if (type === 'grid') return 'border-emerald-600/80 bg-emerald-500/10';
    if (type === 'image') return 'border-amber-600/80 bg-amber-500/15';
    if (type === 'text') return 'border-slate-300/80 bg-slate-200/20 dark:border-slate-700';
    return 'border-slate-400/70 bg-slate-100/30 dark:border-slate-600 dark:bg-slate-800/30';
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
        <span className="font-mono">
          2D Kutu Geometri Önizlemesi ({viewportWidth}px genişlik)
        </span>
        <span className="font-mono">
          Mavi: Flex · Yeşil: Grid · Turuncu: Görsel · Gri: Blok/Metin
        </span>
      </div>
      <div
        style={{ height: `${canvasHeight}px` }}
        className="relative w-full overflow-hidden rounded-md border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950"
      >
        {flatBoxes.map((b) => {
          if (b.y > canvasHeight) return null;
          const isSelected = selectedNodeId === b.nodeId;
          const leftPct = Math.max(0, Math.min(98, b.x * scaleX));
          const widthPct = Math.max(2, Math.min(100 - leftPct, b.width * scaleX));
          return (
            <button
              key={b.id}
              type="button"
              onClick={() => onSelectNode(b.nodeId)}
              title={`${b.tagName} (${b.boxType}) — x:${b.x} y:${b.y} ${b.width}×${b.height}px`}
              style={{
                left: `${leftPct}%`,
                top: `${b.y}px`,
                width: `${widthPct}%`,
                height: `${Math.max(16, Math.min(b.height, canvasHeight - b.y))}px`,
              }}
              className={`absolute overflow-hidden border text-left transition-colors ${
                isSelected
                  ? 'z-10 border-red-600 bg-red-500/20 ring-1 ring-red-600'
                  : boxColor(b.boxType)
              }`}
            >
              <span className="block truncate px-1 font-mono text-[9px] text-slate-700 dark:text-slate-300">
                {b.tagName} ({b.width}×{b.height})
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export const LayoutWireframeRenderer: React.FC<{
  box: LayoutBox;
  selectedNodeId: number | null;
  onSelectNode: (nodeId: number) => void;
  depth?: number;
}> = ({ box, selectedNodeId, onSelectNode, depth = 0 }) => {
  if (depth > 8) return null;
  const isSelected = selectedNodeId === box.nodeId;

  return (
    <div
      onClick={(e) => {
        e.stopPropagation();
        onSelectNode(box.nodeId);
      }}
      className={`my-1 rounded border p-2 text-xs transition-colors ${
        isSelected
          ? 'border-red-600 bg-red-50/70 dark:border-red-500 dark:bg-red-950/30'
          : 'border-slate-300/80 bg-white/70 hover:border-slate-400 dark:border-slate-700 dark:bg-slate-900/50'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-slate-600 dark:text-slate-400">
        <span className="font-semibold text-slate-900 dark:text-slate-100">
          {box.tagName} ({box.boxType})
        </span>
        <span className="tabular-nums">
          x:{box.x} · y:{box.y} · {box.width}×{box.height}px
        </span>
      </div>
      {box.textPreview && (
        <div className="mt-1 truncate text-[12px] text-slate-700 dark:text-slate-300">
          {box.textPreview}
        </div>
      )}
      {box.children.length > 0 && (
        <div className="mt-1.5 space-y-1 pl-2">
          {box.children.slice(0, 30).map((child) => (
            <LayoutWireframeRenderer
              key={child.id}
              box={child}
              selectedNodeId={selectedNodeId}
              onSelectNode={onSelectNode}
              depth={depth + 1}
            />
          ))}
          {box.children.length > 30 && (
            <div className="text-[11px] text-slate-500">
              +{box.children.length - 30} alt kutu daha…
            </div>
          )}
        </div>
      )}
    </div>
  );
};
