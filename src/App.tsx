import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  ExternalLink,
  Globe,
  Home,
  Loader2,
  Mail,
  Monitor,
  Moon,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  RotateCw,
  Search,
  ShieldCheck,
  Smartphone,
  Sun,
  Tablet,
  X,
} from 'lucide-react';
import { AccountModal } from './components/AccountModal.tsx';
import { BatchAnalyzerView } from './components/BatchAnalyzerView.tsx';
import { EngineLabView } from './components/EngineLabView.tsx';
import { InspectorPanel, type InspectorTab } from './components/InspectorPanel.tsx';
import { SearchEngineView } from './components/SearchEngineView.tsx';
import {
  clearWipstrHistory,
  connectWipstrMailSocket,
  deleteWipstrHistoryItem,
  deleteWipstrMailMessage,
  fetchWipstrMailbox,
  fetchWipstrMailSession,
  loginWipstrMailAccount,
  logoutWipstrMailAccount,
  markWipstrConversationRead,
  recordWipstrHistory,
  registerWipstrMailAccount,
  saveWipstrAccountPreferences,
  sendWipstrMail,
  toggleWipstrBookmark,
  updateWipstrMailFlags,
  type WipstrAccount,
  type WipstrBookmark,
  type WipstrDirectoryPeer,
  type WipstrHistoryEntry,
  type WipstrMailState,
  type WipstrSocketClient,
} from './wipstrMail.ts';
import { BUILTIN_PAGES } from './engine/builtinPages.ts';
import { resolveSafeUrl } from './engine/fastAnalyzer.ts';
import {
  LayoutPaintBlueprint,
  LayoutWireframeRenderer,
  type NavigateOptions,
  ParsDocumentRenderer,
  renderHighlightedText,
} from './engine/parsRenderer.tsx';
import { executeParsEngine } from './engine/runEngine.ts';
import type { EngineExecutionResult, NetworkMetrics, ParsNode } from './engine/types.ts';

interface BookmarkItem {
  url: string;
  title: string;
}

const BOOKMARKS_STORAGE_KEY = 'wipstr_bookmarks_v2';
const DEFAULT_BOOKMARKS: BookmarkItem[] = [
  { url: 'wipstr://ana-sayfa', title: 'Wipstr Ana Sayfa' },
  { url: 'https://tr.wikipedia.org/wiki/T%C3%BCrkiye', title: 'Vikipedi TR' },
  { url: 'https://www.turkiye.gov.tr', title: 'e-Devlet' },
  { url: 'https://www.tubitak.gov.tr', title: 'TÜBİTAK' },
  { url: 'https://www.aa.com.tr/tr', title: 'Anadolu Ajansı' },
  { url: 'https://www.bbc.com/turkce', title: 'BBC Türkçe' },
  { url: 'https://evrimagaci.org', title: 'Evrim Ağacı' },
  { url: 'https://www.trendyol.com', title: 'Trendyol' },
  { url: 'https://developer.mozilla.org/en-US/docs/Web/HTML', title: 'MDN HTML' },
];

type WorkspaceView = 'arama' | 'tarayici' | 'analiz' | 'toplu' | 'mimari';
type RenderMode = 'canli' | 'motor' | 'okuyucu' | 'kutu' | 'kaynak';
type ViewportPreset = 1280 | 768 | 390;

interface BrowserTab {
  id: string;
  url: string;
  history: string[];
  historyIndex: number;
  engineResult: EngineExecutionResult;
  externalCssList: string[];
  renderMode: RenderMode;
  selectedNodeId: number | null;
  loading: boolean;
  errorMsg: string | null;
}

const QUICK_PRESETS: { label: string; url: string }[] = [
  { label: 'Ana Sayfa', url: 'wipstr://ana-sayfa' },
  { label: 'YouTube', url: 'https://www.youtube.com' },
  { label: 'Vikipedi TR', url: 'https://tr.wikipedia.org/wiki/T%C3%BCrkiye' },
  { label: 'e-Devlet', url: 'https://www.turkiye.gov.tr' },
  { label: 'TÜBİTAK', url: 'https://www.tubitak.gov.tr' },
  { label: 'TDK', url: 'https://sozluk.gov.tr' },
  { label: 'GitHub', url: 'https://github.com' },
  { label: 'Reddit', url: 'https://www.reddit.com' },
  { label: 'Trendyol', url: 'https://www.trendyol.com' },
  { label: 'Amazon', url: 'https://www.amazon.com' },
  { label: 'BBC Türkçe', url: 'https://www.bbc.com/turkce' },
  { label: 'OpenAI', url: 'https://openai.com' },
  { label: 'DuckDuckGo', url: 'https://html.duckduckgo.com/html/' },
  { label: 'Google', url: 'https://www.google.com' },
];

const VIEWPORT_PRESETS: { width: ViewportPreset; label: string; shortLabel: string; icon: 'desktop' | 'tablet' | 'mobile' }[] = [
  { width: 1280, label: 'Masaüstü (1280px)', shortLabel: '1280px', icon: 'desktop' },
  { width: 768, label: 'Tablet (768px)', shortLabel: '768px', icon: 'tablet' },
  { width: 390, label: 'Mobil (390px)', shortLabel: '390px', icon: 'mobile' },
];

function runBuiltinPage(url: string, viewportWidth: number, prefersDark = false): EngineExecutionResult {
  const normalizedUrl = url.replace(/^pars:\/\//i, 'wipstr://');
  const page = BUILTIN_PAGES[normalizedUrl] ?? BUILTIN_PAGES['wipstr://ana-sayfa'];
  const byteLength = new TextEncoder().encode(page.html).length;
  const network: NetworkMetrics = {
    requestedUrl: page.url,
    finalUrl: page.url,
    statusCode: 200,
    statusText: 'OK',
    contentType: 'text/html; charset=utf-8',
    dnsLookupMs: 0,
    ttfbMs: 0,
    downloadMs: 0,
    totalNetworkMs: 0,
    byteLength,
    cacheStatus: 'YEREL',
    headers: { 'x-wipstr-source': 'yerel-yerlesik-belge' },
    externalCssUrls: [],
  };
  return executeParsEngine({ url: page.url, rawHtml: page.html, network, viewportWidth, prefersDark });
}

function hasFrameRestriction(headers: Record<string, string>): boolean {
  const xfo = (headers['x-frame-options'] || '').toLowerCase();
  if (xfo.includes('deny') || xfo.includes('sameorigin')) return true;
  const csp = (headers['content-security-policy'] || '').toLowerCase();
  if (csp.includes('frame-ancestors')) {
    const match = csp.match(/frame-ancestors\s+([^;]+)/);
    if (match && !match[1].includes('*')) return true;
  }
  return false;
}

function shouldAutoLiveMode(result: EngineExecutionResult): boolean {
  const url = result.url.toLowerCase();
  if (!url.startsWith('http://') && !url.startsWith('https://')) return false;
  if (result.network.statusCode < 200 || result.network.statusCode >= 400) return false;
  const ct = (result.network.contentType || '').toLowerCase();
  if (ct && !/html|xhtml/i.test(ct)) return false;
  const trimmed = result.rawHtml.trim();
  if (!trimmed || trimmed.startsWith('{') || trimmed.startsWith('[')) return false;
  if (url.includes('/httpservice/retry/enablejs')) return false;
  if (result.analysis.renderNotice?.includes('Cloudflare')) return false;
  if (/<title>\s*(just a moment|attention required|access denied)/i.test(trimmed.slice(0, 4096))) {
    return false;
  }
  return true;
}

function createInitialTab(id: string, url = 'wipstr://ana-sayfa', viewportWidth = 1280): BrowserTab {
  return {
    id,
    url,
    history: [url],
    historyIndex: 0,
    engineResult: runBuiltinPage(url, viewportWidth),
    externalCssList: [],
    renderMode: 'motor',
    selectedNodeId: null,
    loading: false,
    errorMsg: null,
  };
}

function countTextMatches(node: ParsNode, query: string): number {
  const q = query.trim();
  if (q.length < 2) return 0;
  const lowerQ = q.toLocaleLowerCase('tr-TR');
  let count = 0;

  function walk(n: ParsNode) {
    if (n.nodeType === 'comment') return;
    if (n.nodeType === 'element') {
      if (['head', 'script', 'style', 'meta', 'link', 'title', 'noscript', 'template', 'svg'].includes(n.tagName)) {
        return;
      }
      if (n.computedStyle?.display === 'none') return;
    }
    if (n.nodeType === 'text' && n.textContent) {
      const lower = n.textContent.toLocaleLowerCase('tr-TR');
      let pos = lower.indexOf(lowerQ);
      while (pos !== -1) {
        count += 1;
        pos = lower.indexOf(lowerQ, pos + q.length);
      }
    }
    for (const c of n.children) walk(c);
  }
  walk(node);
  return count;
}

function detectDeviceViewportPreset(): ViewportPreset {
  if (typeof window === 'undefined') return 1280;
  if (window.innerWidth < 640) return 390;
  if (window.innerWidth < 1024) return 768;
  return 1280;
}

export default function App() {
  const [view, setView] = useState<WorkspaceView>('arama');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('ozet');
  const [darkMode, setDarkMode] = useState(false);
  const [viewportWidth, setViewportWidth] = useState<ViewportPreset>(detectDeviceViewportPreset);
  const manualViewportRef = useRef(false);

  const [tabs, setTabs] = useState<BrowserTab[]>(() => [
    createInitialTab('sekme-1', 'wipstr://ana-sayfa', detectDeviceViewportPreset()),
  ]);
  const [activeTabId, setActiveTabId] = useState('sekme-1');
  const [addressInput, setAddressInput] = useState('wipstr://ana-sayfa');
  const [findQuery, setFindQuery] = useState('');

  const [cacheNotice, setCacheNotice] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [accountOpen, setAccountOpen] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [wipstrAccount, setWipstrAccount] = useState<WipstrAccount | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSuccess, setAuthSuccess] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [mailState, setMailState] = useState<WipstrMailState>({
    inbox: [],
    sent: [],
    unreadCount: 0,
  });
  const [mailDirectory, setMailDirectory] = useState<WipstrDirectoryPeer[]>([]);
  const [onlineAddresses, setOnlineAddresses] = useState<string[]>([]);
  const [typingPeers, setTypingPeers] = useState<Record<string, boolean>>({});
  const [cloudBookmarks, setCloudBookmarks] = useState<WipstrBookmark[]>([]);
  const [cloudHistory, setCloudHistory] = useState<WipstrHistoryEntry[]>([]);
  const [preferProxyOverride, setPreferProxyOverride] = useState<boolean | null>(null);
  const [liveReloadNonce, setLiveReloadNonce] = useState(0);
  const [showInspector, setShowInspector] = useState(true);

  const proxyIframeRef = useRef<HTMLIFrameElement | null>(null);
  const mailSocketRef = useRef<WipstrSocketClient | null>(null);
  const lastRecordedHistoryRef = useRef<string>('');

  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>(() => {
    try {
      const saved = localStorage.getItem(BOOKMARKS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_BOOKMARKS;
  });

  useEffect(() => {
    try {
      localStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(bookmarks));
    } catch {
      // ignore storage errors
    }
  }, [bookmarks]);

  const applySessionPayload = useCallback(
    (payload: {
      account: WipstrAccount | null;
      mail?: WipstrMailState;
      directory?: WipstrDirectoryPeer[];
      onlineAddresses?: string[];
    }) => {
      const acc = payload.account;
      setWipstrAccount(acc);
      if (!acc) {
        setMailState({ inbox: [], sent: [], unreadCount: 0 });
        setMailDirectory([]);
        setOnlineAddresses([]);
        setTypingPeers({});
        setCloudBookmarks([]);
        setCloudHistory([]);
        return;
      }
      if (payload.mail) {
        setMailState(payload.mail);
      }
      if (payload.directory) {
        setMailDirectory(payload.directory);
      }
      if (payload.onlineAddresses) {
        setOnlineAddresses(payload.onlineAddresses);
      }
      setCloudBookmarks(acc.bookmarks || []);
      setCloudHistory(acc.history || []);
      setDarkMode(acc.theme === 'dark');
      const nextVp = (Number(acc.defaultViewport) as ViewportPreset) || 1280;
      if (
        typeof window !== 'undefined' &&
        window.innerWidth >= 1024 &&
        !manualViewportRef.current &&
        nextVp !== viewportWidth
      ) {
        setViewportWidth(nextVp);
      }
    },
    [viewportWidth]
  );

  useEffect(() => {
    let active = true;
    fetchWipstrMailSession()
      .then((payload) => {
        if (!active) return;
        applySessionPayload(payload);
      })
      .catch(() => {
        if (active) applySessionPayload({ account: null });
      })
      .finally(() => {
        if (active) setAuthReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const accountAddress = wipstrAccount?.address;
    if (!accountAddress) {
      mailSocketRef.current = null;
      return;
    }

    const typingTimeouts = new Map<string, ReturnType<typeof setTimeout>>();

    const client = connectWipstrMailSocket({
      onMailReceived(msg) {
        setMailState((prev) => {
          if (prev.inbox.some((item) => item.id === msg.id)) return prev;
          const nextInbox = [msg, ...prev.inbox];
          return {
            ...prev,
            inbox: nextInbox,
            unreadCount: nextInbox.filter((m) => !m.read).length,
          };
        });
        setMailDirectory((prev) => {
          if (msg.fromAddress === accountAddress || prev.some((p) => p.address === msg.fromAddress)) {
            return prev;
          }
          return [{ address: msg.fromAddress, displayName: msg.fromName }, ...prev];
        });
      },
      onMailSent(msg) {
        setMailState((prev) => {
          if (prev.sent.some((item) => item.id === msg.id)) return prev;
          return {
            ...prev,
            sent: [msg, ...prev.sent],
          };
        });
      },
      onPresenceUpdate(addrs) {
        setOnlineAddresses(addrs);
      },
      onDirectoryPeer(peer) {
        if (peer.address === accountAddress) return;
        setMailDirectory((prev) =>
          prev.some((p) => p.address === peer.address) ? prev : [peer, ...prev]
        );
      },
      onTypingUpdate(fromAddress, isTyping) {
        const existingTimer = typingTimeouts.get(fromAddress);
        if (existingTimer) clearTimeout(existingTimer);
        setTypingPeers((prev) => ({ ...prev, [fromAddress]: isTyping }));
        if (isTyping) {
          typingTimeouts.set(
            fromAddress,
            setTimeout(() => {
              setTypingPeers((prev) => ({ ...prev, [fromAddress]: false }));
            }, 3000)
          );
        }
      },
      onReconnected() {
        void fetchWipstrMailbox()
          .then((next) => {
            setMailState({
              inbox: next.inbox,
              sent: next.sent,
              unreadCount: next.unreadCount,
            });
            setMailDirectory(next.directory);
            if (next.onlineAddresses) {
              setOnlineAddresses(next.onlineAddresses);
            }
          })
          .catch(() => {});
      },
    });

    mailSocketRef.current = client;
    return () => {
      for (const timer of typingTimeouts.values()) clearTimeout(timer);
      typingTimeouts.clear();
      client.close();
      if (mailSocketRef.current === client) {
        mailSocketRef.current = null;
      }
    };
  }, [wipstrAccount?.address]);

  const effectiveBookmarks: BookmarkItem[] = useMemo(() => {
    if (wipstrAccount && cloudBookmarks.length > 0) {
      return cloudBookmarks.map((b) => ({ url: b.url, title: b.title }));
    }
    return bookmarks;
  }, [wipstrAccount, cloudBookmarks, bookmarks]);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId]
  );

  const { engineResult, selectedNodeId, loading, errorMsg, renderMode, history, historyIndex } = activeTab;
  const isCurrentBookmarked = useMemo(
    () => effectiveBookmarks.some((b) => b.url === engineResult.url),
    [effectiveBookmarks, engineResult.url]
  );

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  const updateTabById = useCallback((tabId: string, updater: (tab: BrowserTab) => BrowserTab) => {
    setTabs((prev) => prev.map((t) => (t.id === tabId ? updater(t) : t)));
  }, []);

  const navigateTo = useCallback(
    async (
      rawTarget: string,
      options: NavigateOptions & { pushHistory?: boolean; bypassCache?: boolean; switchToBrowser?: boolean; targetTabId?: string } = {}
    ) => {
      const {
        pushHistory = true,
        bypassCache = false,
        switchToBrowser = false,
        targetTabId,
        method = 'GET',
        formBody,
      } = options;
      const resolvedTabId = targetTabId ?? activeTabId;
      const trimmed = rawTarget.trim();
      if (!trimmed) return;

      const isLikelyWebUrl = (() => {
        if (
          trimmed.startsWith('wipstr://') ||
          trimmed.startsWith('pars://') ||
          /^https?:\/\//i.test(trimmed)
        ) {
          return true;
        }
        if (/\s/.test(trimmed) || !trimmed.includes('.')) return false;
        try {
          const parsed = new URL(`https://${trimmed}`);
          const parts = parsed.hostname.split('.').filter(Boolean);
          const tld = parts[parts.length - 1] || '';
          return parts.length >= 2 && tld.length >= 2 && !/^\d+$/.test(tld);
        } catch {
          return false;
        }
      })();

      if (!isLikelyWebUrl) {
        setSearchQuery(trimmed);
        setView('arama');
        return;
      }

      let target =
        trimmed.startsWith('wipstr://') || trimmed.startsWith('pars://') || /^https?:\/\//i.test(trimmed)
          ? trimmed.replace(/^pars:\/\//i, 'wipstr://')
          : `https://${trimmed}`;

      try {
        const parsedTarget = new URL(target);
        if (
          (parsedTarget.hostname === 'duckduckgo.com' || parsedTarget.hostname === 'www.duckduckgo.com') &&
          parsedTarget.pathname === '/' &&
          parsedTarget.searchParams.has('q')
        ) {
          target = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(parsedTarget.searchParams.get('q') || '')}`;
        }
      } catch {
        // ignore URL normalization fallback
      }

      setAddressInput(target);
      if (switchToBrowser) {
        setView('tarayici');
      }

      if (target === 'wipstr://eposta' || target === 'wipstr://mail') {
        setAccountOpen(true);
        return;
      }

      if (target.startsWith('wipstr://')) {
        const result = runBuiltinPage(target, viewportWidth, darkMode);
        updateTabById(resolvedTabId, (tab) => {
          const nextHistory = pushHistory
            ? [...tab.history.slice(0, tab.historyIndex + 1), target]
            : tab.history;
          return {
            ...tab,
            url: target,
            engineResult: result,
            externalCssList: [],
            renderMode: tab.renderMode === 'canli' ? 'motor' : tab.renderMode,
            selectedNodeId: null,
            loading: false,
            errorMsg: null,
            history: nextHistory,
            historyIndex: pushHistory ? nextHistory.length - 1 : tab.historyIndex,
          };
        });
        return;
      }

      updateTabById(resolvedTabId, (tab) => ({
        ...tab,
        loading: true,
        errorMsg: null,
        selectedNodeId: null,
      }));

      try {
        const res = await fetch('/api/fetch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: target, bypassCache, method, formBody }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Sayfa yüklenemedi.');
        }

        const externalCssList: string[] = Array.isArray(data.externalCssList) ? data.externalCssList : [];
        const result = executeParsEngine({
          url: data.network.finalUrl,
          rawHtml: data.rawHtml,
          externalCssList,
          network: data.network,
          viewportWidth,
          prefersDark: darkMode,
        });

        const autoLive = method === 'GET' && shouldAutoLiveMode(result);
        setAddressInput(data.network.finalUrl);
        setPreferProxyOverride(null);
        setLiveReloadNonce(0);
        updateTabById(resolvedTabId, (tab) => {
          const nextHistory = pushHistory
            ? [...tab.history.slice(0, tab.historyIndex + 1), data.network.finalUrl]
            : tab.history;
          const nextMode: RenderMode =
            tab.renderMode === 'okuyucu' || tab.renderMode === 'kutu' || tab.renderMode === 'kaynak'
              ? tab.renderMode
              : autoLive
              ? 'canli'
              : 'motor';
          return {
            ...tab,
            url: data.network.finalUrl,
            engineResult: result,
            externalCssList,
            renderMode: nextMode,
            loading: false,
            errorMsg: null,
            history: nextHistory,
            historyIndex: pushHistory ? nextHistory.length - 1 : tab.historyIndex,
          };
        });

        if (wipstrAccount && method === 'GET' && lastRecordedHistoryRef.current !== data.network.finalUrl) {
          lastRecordedHistoryRef.current = data.network.finalUrl;
          void recordWipstrHistory(
            data.network.finalUrl,
            result.analysis.title || data.network.finalUrl
          )
            .then((res) => setCloudHistory(res.history))
            .catch(() => {});
        }
      } catch (err) {
        updateTabById(resolvedTabId, (tab) => ({
          ...tab,
          loading: false,
          errorMsg: err instanceof Error ? err.message : 'Bağlantı kurulamadı.',
        }));
      }
    },
    [activeTabId, darkMode, updateTabById, viewportWidth, wipstrAccount]
  );

  const openDirectFrameFallback = useCallback(
    (rawUrl: string) => {
      const normalized = /^https?:\/\//i.test(rawUrl.trim())
        ? rawUrl.trim()
        : `https://${rawUrl.trim()}`;
      if (!/^https?:\/\//i.test(normalized)) return;
      const syntheticNetwork: NetworkMetrics = {
        requestedUrl: normalized,
        finalUrl: normalized,
        statusCode: 200,
        statusText: 'Doğrudan Çerçeve',
        contentType: 'text/html; charset=utf-8',
        dnsLookupMs: 0,
        ttfbMs: 0,
        downloadMs: 0,
        totalNetworkMs: 0,
        byteLength: 0,
        cacheStatus: 'CANLI_AG',
        headers: {},
        externalCssUrls: [],
      };
      const result = executeParsEngine({
        url: normalized,
        rawHtml: `<!doctype html><html><head><title>${normalized}</title></head><body><main><h1>${normalized}</h1><p>Doğrudan web çerçevesinde açılıyor.</p></main></body></html>`,
        network: syntheticNetwork,
        viewportWidth,
        prefersDark: darkMode,
      });
      setPreferProxyOverride(false);
      setLiveReloadNonce(0);
      setAddressInput(normalized);
      updateTabById(activeTabId, (tab) => {
        const nextHistory = [...tab.history.slice(0, tab.historyIndex + 1), normalized];
        return {
          ...tab,
          url: normalized,
          engineResult: result,
          externalCssList: [],
          renderMode: 'canli',
          loading: false,
          errorMsg: null,
          history: nextHistory,
          historyIndex: nextHistory.length - 1,
        };
      });
    },
    [activeTabId, darkMode, updateTabById, viewportWidth]
  );

  useEffect(() => {
    function handleProxyMessage(event: MessageEvent) {
      if (event.source !== proxyIframeRef.current?.contentWindow) return;
      const data = event.data as {
        type?: unknown;
        url?: unknown;
        method?: unknown;
        formBody?: unknown;
      } | null;
      if (!data || typeof data.url !== 'string' || !/^https?:\/\//i.test(data.url)) return;

      if (data.type === 'wipstr-proxy-url') {
        setAddressInput(data.url);
        return;
      }

      if (data.type === 'wipstr-proxy-navigate') {
        const method = data.method === 'POST' ? 'POST' : 'GET';
        let cleanFormBody: Record<string, string> | undefined;
        if (
          method === 'POST' &&
          data.formBody &&
          typeof data.formBody === 'object' &&
          !Array.isArray(data.formBody)
        ) {
          cleanFormBody = {};
          for (const [k, v] of Object.entries(data.formBody as Record<string, unknown>).slice(0, 40)) {
            if (typeof v === 'string') {
              cleanFormBody[k] = v;
            }
          }
        }
        void navigateTo(data.url, { pushHistory: true, method, formBody: cleanFormBody });
      }
    }
    window.addEventListener('message', handleProxyMessage);
    return () => window.removeEventListener('message', handleProxyMessage);
  }, [navigateTo]);

  function reflowAllTabs(nextWidth: ViewportPreset, nextDark: boolean) {
    setTabs((prev) =>
      prev.map((tab) => ({
        ...tab,
        engineResult: executeParsEngine({
          url: tab.engineResult.url,
          rawHtml: tab.engineResult.rawHtml,
          externalCssList: tab.externalCssList,
          network: tab.engineResult.network,
          viewportWidth: nextWidth,
          prefersDark: nextDark,
        }),
      }))
    );
  }

  function handleViewportChange(newWidth: ViewportPreset) {
    manualViewportRef.current = true;
    setViewportWidth(newWidth);
    reflowAllTabs(newWidth, darkMode);
  }

  useEffect(() => {
    function handleResize() {
      if (manualViewportRef.current) return;
      const next = detectDeviceViewportPreset();
      setViewportWidth((prev) => {
        if (prev !== next) {
          reflowAllTabs(next, darkMode);
        }
        return next;
      });
    }
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [darkMode]);

  function handleToggleDarkMode() {
    const nextDark = !darkMode;
    setDarkMode(nextDark);
    reflowAllTabs(viewportWidth, nextDark);
  }

  async function handleToggleBookmark() {
    const url = engineResult.url;
    const title = (engineResult.analysis.title || url).slice(0, 48);
    if (isCurrentBookmarked) {
      setBookmarks((prev) => prev.filter((b) => b.url !== url));
      if (wipstrAccount) {
        try {
          const res = await toggleWipstrBookmark('remove', url);
          setCloudBookmarks(res.bookmarks);
        } catch {
          // ignore transient error
        }
      }
    } else {
      setBookmarks((prev) => [{ url, title }, ...prev.filter((b) => b.url !== url)].slice(0, 12));
      if (wipstrAccount) {
        try {
          const res = await toggleWipstrBookmark('save', url, title);
          setCloudBookmarks(res.bookmarks);
        } catch {
          // ignore transient error
        }
      }
    }
  }

  async function handleWipstrLogin(identifier: string, password: string) {
    setSigningIn(true);
    setAuthError(null);
    setAuthSuccess(null);
    try {
      const payload = await loginWipstrMailAccount(identifier, password);
      applySessionPayload(payload);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Giriş yapılamadı.');
    } finally {
      setSigningIn(false);
    }
  }

  async function handleWipstrRegister(username: string, displayName: string, password: string) {
    setSigningIn(true);
    setAuthError(null);
    setAuthSuccess(null);
    try {
      const payload = await registerWipstrMailAccount({
        username,
        displayName,
        password,
        theme: darkMode ? 'dark' : 'light',
        defaultViewport: String(viewportWidth) as '1280' | '768' | '390',
      });
      applySessionPayload(payload);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Wipstr E-posta hesabı açılamadı.');
    } finally {
      setSigningIn(false);
    }
  }

  async function handleWipstrLogout() {
    setAuthError(null);
    setAuthSuccess(null);
    await logoutWipstrMailAccount();
    applySessionPayload({ account: null });
  }

  function handleNewTab() {
    const newId = `sekme-${Date.now().toString(36)}`;
    const tab = createInitialTab(newId, 'wipstr://ana-sayfa', viewportWidth);
    if (darkMode) {
      tab.engineResult = runBuiltinPage('wipstr://ana-sayfa', viewportWidth, true);
    }
    setTabs((prev) => [...prev, tab]);
    setActiveTabId(newId);
    setAddressInput(tab.url);
  }

  function handleSelectTab(tab: BrowserTab) {
    setActiveTabId(tab.id);
    setAddressInput(tab.url);
  }

  function handleCloseTab(e: React.MouseEvent, tabId: string) {
    e.stopPropagation();
    if (tabs.length <= 1) return;
    const idx = tabs.findIndex((t) => t.id === tabId);
    const nextTabs = tabs.filter((t) => t.id !== tabId);
    setTabs(nextTabs);
    if (activeTabId === tabId) {
      const fallback = nextTabs[Math.max(0, idx - 1)] ?? nextTabs[0];
      setActiveTabId(fallback.id);
      setAddressInput(fallback.url);
    }
  }

  function handleBack() {
    if (historyIndex <= 0) return;
    const prevIdx = historyIndex - 1;
    const targetUrl = history[prevIdx];
    updateTabById(activeTab.id, (tab) => ({ ...tab, historyIndex: prevIdx }));
    navigateTo(targetUrl, { pushHistory: false, targetTabId: activeTab.id });
  }

  function handleForward() {
    if (historyIndex >= history.length - 1) return;
    const nextIdx = historyIndex + 1;
    const targetUrl = history[nextIdx];
    updateTabById(activeTab.id, (tab) => ({ ...tab, historyIndex: nextIdx }));
    navigateTo(targetUrl, { pushHistory: false, targetTabId: activeTab.id });
  }

  function handleReload() {
    navigateTo(engineResult.url, {
      pushHistory: false,
      bypassCache: true,
      targetTabId: activeTab.id,
    });
  }

  async function handleClearCache() {
    try {
      await fetch('/api/cache', { method: 'DELETE' });
      setCacheNotice('Önbellek temizlendi');
      setTimeout(() => setCacheNotice(null), 2200);
    } catch {
      setCacheNotice('Temizlenemedi');
      setTimeout(() => setCacheNotice(null), 2200);
    }
  }

  function handleSelectNode(nodeId: number) {
    updateTabById(activeTab.id, (tab) => ({ ...tab, selectedNodeId: nodeId }));
    setInspectorTab('css');
  }

  function setRenderMode(mode: RenderMode) {
    updateTabById(activeTab.id, (tab) => ({ ...tab, renderMode: mode }));
  }

  const findMatchCount = useMemo(
    () => countTextMatches(engineResult.document, findQuery),
    [engineResult.document, findQuery]
  );

  const cacheLabel =
    engineResult.network.cacheStatus === 'ONBELLEK_HIT'
      ? 'Önbellek Hit'
      : engineResult.network.cacheStatus === 'YEREL'
      ? 'Yerel Belge'
      : 'Canlı Ağ';

  return (
    <div className="min-h-screen overflow-x-clip bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Bar Contract: 3 zones on desktop, stacked scrollable nav on mobile */}
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2.5 sm:px-6 md:flex-nowrap md:gap-8 md:py-3.5">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => {
              setView('arama');
            }}
            className="order-1 flex min-h-[38px] items-center font-display whitespace-nowrap shrink-0 text-left text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100"
          >
            Wipstr
          </button>

          {/* Zone 2: 5 clean single-line navigation links */}
          <nav className="no-scrollbar order-3 flex w-full items-center gap-4 overflow-x-auto border-t border-slate-100 pt-1.5 text-xs font-medium sm:gap-6 sm:text-sm md:order-2 md:w-auto md:border-t-0 md:pt-0 dark:border-slate-800">
            {(
              [
                { id: 'arama', label: 'Wipstr Arama' },
                { id: 'tarayici', label: 'Pars Tarayıcı' },
                { id: 'analiz', label: 'Hızlı Analiz' },
                { id: 'toplu', label: 'Toplu Tarama' },
                { id: 'mimari', label: 'Motor Mimarisi' },
              ] as { id: WorkspaceView; label: string }[]
            ).map((item) => {
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setView(item.id)}
                  className={`whitespace-nowrap shrink-0 border-b-2 py-1.5 transition-colors ${
                    active
                      ? 'border-red-700 text-slate-900 dark:border-red-500 dark:text-slate-100'
                      : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:text-slate-400 dark:hover:border-slate-700 dark:hover:text-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary Action (Wipstr E-posta) */}
          <div className="order-2 shrink-0 md:order-3">
            <button
              type="button"
              onClick={() => setAccountOpen(true)}
              className="flex min-h-[38px] max-w-[190px] items-center gap-2 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 sm:px-4 sm:py-2 dark:border-slate-700 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
            >
              <Mail className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                {wipstrAccount
                  ? mailState.unreadCount > 0
                    ? `${wipstrAccount.username} · ${mailState.unreadCount}`
                    : `${wipstrAccount.username}@wipstr.tr`
                  : 'Wipstr E-posta'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Browser Tabs, Address & Navigation Toolbar */}
      {(view === 'tarayici' || view === 'analiz') && (
        <div className="border-b border-slate-200 bg-white/80 dark:border-slate-800 dark:bg-slate-900/70">
          <div className="mx-auto max-w-[1440px] space-y-2 px-3 pt-2 pb-2.5 sm:space-y-2.5 sm:px-6 sm:pt-2.5 sm:pb-3">
            {/* Multi-Tab Strip */}
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {tabs.map((tab) => {
                const isActive = tab.id === activeTab.id;
                return (
                  <div
                    key={tab.id}
                    onClick={() => handleSelectTab(tab)}
                    role="tab"
                    tabIndex={0}
                    aria-selected={isActive}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') handleSelectTab(tab);
                    }}
                    className={`group flex max-w-[180px] min-w-[110px] shrink-0 cursor-pointer items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs transition-colors sm:max-w-[200px] sm:min-w-[120px] ${
                      isActive
                        ? 'border-slate-300 bg-slate-100 font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                        : 'border-transparent bg-transparent text-slate-500 hover:bg-slate-100/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800/50 dark:hover:text-slate-200'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      {tab.loading ? (
                        <Loader2 className="h-3 w-3 shrink-0 animate-spin text-red-700 dark:text-red-400" />
                      ) : (
                        <Globe className="h-3 w-3 shrink-0 opacity-60" />
                      )}
                      <span className="truncate">{tab.engineResult.analysis.title || tab.url}</span>
                    </div>
                    {tabs.length > 1 && (
                      <button
                        type="button"
                        onClick={(e) => handleCloseTab(e, tab.id)}
                        aria-label="Sekmeyi kapat"
                        className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-800 dark:hover:bg-slate-700 dark:hover:text-slate-100"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                );
              })}
              <button
                type="button"
                onClick={handleNewTab}
                title="Yeni Sekme Aç"
                className="flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-dashed border-slate-300 px-2.5 text-xs font-medium text-slate-600 hover:border-slate-400 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Yeni Sekme</span>
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                navigateTo(addressInput);
              }}
              className="flex flex-wrap items-center gap-2"
            >
              {/* Address Input + Submit: Full-width primary row on mobile */}
              <div className="order-1 flex w-full items-center gap-1.5 sm:order-2 sm:w-auto sm:min-w-[260px] sm:flex-1">
                <div className="flex min-w-0 flex-1 items-center gap-2 rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1.5 focus-within:border-slate-900 sm:px-3 dark:border-slate-700 dark:bg-slate-950 dark:focus-within:border-slate-400">
                  <Globe className="h-4 w-4 shrink-0 text-slate-400" />
                  <input
                    type="text"
                    value={addressInput}
                    onChange={(e) => setAddressInput(e.target.value)}
                    placeholder="Web adresi (https://...) veya arama sorgusu…"
                    aria-label="Web adresi veya arama sorgusu"
                    className="min-w-0 w-full bg-transparent font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none sm:text-sm dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={handleToggleBookmark}
                    title={isCurrentBookmarked ? 'Yer iminden kaldır' : 'Yer imlerine ekle'}
                    aria-label="Yer imi ekle veya kaldır"
                    className={`shrink-0 rounded p-1 transition-colors ${
                      isCurrentBookmarked
                        ? 'text-red-700 dark:text-red-400'
                        : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                    }`}
                  >
                    <Bookmark className={`h-4 w-4 ${isCurrentBookmarked ? 'fill-current' : ''}`} />
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-red-700 px-3 text-xs font-semibold text-white transition-colors hover:bg-red-800 disabled:opacity-60 sm:px-4 sm:text-sm"
                >
                  {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Analiz Et</span>
                </button>
              </div>

              {/* Navigation Buttons */}
              <div className="order-2 flex items-center gap-1 sm:order-1">
                <button
                  type="button"
                  onClick={handleBack}
                  disabled={historyIndex <= 0 || loading}
                  title="Geri"
                  className="flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={handleForward}
                  disabled={historyIndex >= history.length - 1 || loading}
                  title="İleri"
                  className="flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={handleReload}
                  disabled={loading}
                  title="Önbelleksiz Yenile"
                  className="flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <RotateCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo('wipstr://ana-sayfa')}
                  title="Ana Sayfa"
                  className="flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <Home className="h-4 w-4" />
                </button>
              </div>

              {/* Responsive Engine Viewport Switcher & Theme Toggle */}
              <div className="order-3 ml-auto flex items-center gap-1.5 sm:ml-0">
                <div
                  className="flex items-center gap-0.5 rounded-md border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-950"
                  title="Motor Görünüm Genişliği (@media ve Kutu Modeli yeniden hesaplanır)"
                >
                  {VIEWPORT_PRESETS.map((vp) => {
                    const active = viewportWidth === vp.width;
                    return (
                      <button
                        key={vp.width}
                        type="button"
                        onClick={() => handleViewportChange(vp.width)}
                        title={vp.label}
                        className={`flex h-8 items-center gap-1 rounded px-2 font-mono text-[11px] font-medium transition-colors ${
                          active
                            ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                            : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                        }`}
                      >
                        {vp.icon === 'desktop' ? (
                          <Monitor className="h-3.5 w-3.5" />
                        ) : vp.icon === 'tablet' ? (
                          <Tablet className="h-3.5 w-3.5" />
                        ) : (
                          <Smartphone className="h-3.5 w-3.5" />
                        )}
                        <span className="hidden xl:inline">{vp.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={handleToggleDarkMode}
                  title={darkMode ? 'Açık Tema' : 'Koyu Tema'}
                  aria-label="Tema değiştir"
                  className="flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </button>
              </div>
            </form>

            {/* Quick Presets & Bookmarks Row (single horizontal scroll row on mobile) */}
            <div className="no-scrollbar flex items-center gap-x-3.5 overflow-x-auto py-0.5 text-xs text-slate-500 sm:flex-wrap sm:gap-x-4 sm:gap-y-1 sm:overflow-visible dark:text-slate-400">
              <span className="shrink-0 font-medium text-slate-700 dark:text-slate-300">Hızlı Testler:</span>
              {QUICK_PRESETS.map((preset) => (
                <button
                  key={preset.url}
                  type="button"
                  onClick={() => navigateTo(preset.url)}
                  className={`shrink-0 whitespace-nowrap transition-colors hover:text-red-700 hover:underline dark:hover:text-red-400 ${
                    engineResult.url === preset.url
                      ? 'font-semibold text-red-700 dark:text-red-400'
                      : ''
                  }`}
                >
                  {preset.label}
                </button>
              ))}
              {effectiveBookmarks.length > 0 && (
                <>
                  <span className="shrink-0 text-slate-300 dark:text-slate-700" aria-hidden="true">|</span>
                  <span className="shrink-0 font-medium text-slate-700 dark:text-slate-300">Yer İmleri:</span>
                  {effectiveBookmarks.map((bm) => (
                    <button
                      key={bm.url}
                      type="button"
                      onClick={() => navigateTo(bm.url)}
                      title={bm.url}
                      className={`max-w-[160px] shrink-0 truncate whitespace-nowrap transition-colors hover:text-red-700 hover:underline dark:hover:text-red-400 ${
                        engineResult.url === bm.url
                          ? 'font-semibold text-red-700 dark:text-red-400'
                          : ''
                      }`}
                    >
                      {bm.title}
                    </button>
                  ))}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main
        className={`mx-auto px-2 py-2.5 sm:px-4 sm:py-3 ${
          view === 'tarayici' ? 'max-w-[1920px]' : 'max-w-[1440px] sm:px-6 sm:py-5'
        }`}
      >
        {view === 'arama' && (
          <SearchEngineView
            initialQuery={searchQuery}
            onOpenInBrowser={(url) =>
              navigateTo(url, { pushHistory: true, switchToBrowser: true })
            }
          />
        )}

        {view === 'tarayici' && (
          <div
            className={`grid gap-3 lg:items-start ${
              showInspector
                ? 'lg:grid-cols-[minmax(0,1fr)_270px] xl:grid-cols-[minmax(0,1fr)_300px]'
                : 'grid-cols-1'
            }`}
          >
            {/* Rendered Viewport */}
            <section className="flex min-h-[600px] min-w-0 flex-col overflow-hidden rounded-lg border border-slate-200 bg-white lg:min-h-[calc(100vh-175px)] dark:border-slate-800 dark:bg-slate-900">
              {/* Viewport Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-2 sm:gap-2.5 sm:px-3.5 dark:border-slate-800">
                <div className="min-w-0 flex-1 basis-full sm:basis-auto">
                  <h2 className="truncate font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {engineResult.analysis.title}
                  </h2>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                    <span>HTTP {engineResult.network.statusCode}</span>
                    <span aria-hidden="true">·</span>
                    <span>{cacheLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span>Ağ {engineResult.network.totalNetworkMs.toFixed(1)} ms</span>
                    <span aria-hidden="true">·</span>
                    <span>Motor {engineResult.timings.totalEngineMs.toFixed(2)} ms</span>
                    <span aria-hidden="true">·</span>
                    <span>{engineResult.viewportWidth}px</span>
                    <span aria-hidden="true">·</span>
                    <span>{(engineResult.network.byteLength / 1024).toFixed(1)} KB</span>
                  </div>
                </div>

                {/* In-Page Find + Render Mode Segmented Control */}
                <div className="flex w-full min-w-0 flex-wrap items-center gap-2 lg:w-auto">
                  {(renderMode === 'motor' || renderMode === 'okuyucu') && (
                    <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 sm:flex-none dark:border-slate-700 dark:bg-slate-950">
                      <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <input
                        type="text"
                        value={findQuery}
                        onChange={(e) => setFindQuery(e.target.value)}
                        placeholder="Sayfada bul…"
                        aria-label="Sayfada metin bul"
                        className="min-w-0 w-full bg-transparent text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none sm:w-28 dark:text-slate-100"
                      />
                      {findQuery.trim().length >= 2 && (
                        <span className="font-mono text-[10px] tabular-nums text-red-700 dark:text-red-400">
                          {findMatchCount}
                        </span>
                      )}
                      {findQuery && (
                        <button
                          type="button"
                          onClick={() => setFindQuery('')}
                          aria-label="Aramayı temizle"
                          className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  )}

                  <div className="no-scrollbar flex max-w-full items-center gap-1 overflow-x-auto rounded-md bg-slate-100 p-1 dark:bg-slate-800">
                    {(
                      [
                        ...(engineResult.url.startsWith('http://') || engineResult.url.startsWith('https://')
                          ? [{ id: 'canli' as RenderMode, label: 'Etkileşimli' }]
                          : []),
                        { id: 'motor' as RenderMode, label: 'Motor Görünümü' },
                        { id: 'okuyucu' as RenderMode, label: 'Okuyucu Modu' },
                        { id: 'kutu' as RenderMode, label: 'Kutu Düzeni' },
                        { id: 'kaynak' as RenderMode, label: 'Kaynak' },
                      ]
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setRenderMode(mode.id)}
                        className={`shrink-0 whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                          renderMode === mode.id
                            ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowInspector((prev) => !prev)}
                    title={showInspector ? 'Site Alanını Genişlet (Denetçiyi Gizle)' : 'Denetçiyi Göster'}
                    className="hidden items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 lg:inline-flex dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {showInspector ? (
                      <>
                        <PanelRightClose className="h-3.5 w-3.5" />
                        <span>Genişlet</span>
                      </>
                    ) : (
                      <>
                        <PanelRightOpen className="h-3.5 w-3.5" />
                        <span>Denetçi</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Viewport Body */}
              <div
                className={`min-w-0 flex-1 overflow-x-hidden overflow-y-auto ${
                  renderMode === 'canli' ? 'p-1.5 sm:p-2.5' : 'p-3 sm:p-5'
                }`}
              >
                {errorMsg ? (
                  <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm sm:p-5 dark:border-red-900 dark:bg-red-950/40">
                    <div className="font-display font-semibold text-red-900 dark:text-red-200">
                      Sayfa yüklenemedi
                    </div>
                    <p className="mt-1 break-words text-xs text-red-800 dark:text-red-300">{errorMsg}</p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={handleReload}
                        className="rounded-md bg-red-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-800"
                      >
                        Tekrar Dene
                      </button>
                      {/^https?:\/\//i.test(addressInput.trim()) && (
                        <>
                          <button
                            type="button"
                            onClick={() => openDirectFrameFallback(addressInput)}
                            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                          >
                            Doğrudan Çerçevede Aç
                          </button>
                          <a
                            href={addressInput.trim()}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                          >
                            <span>Yeni Sekmede Aç</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => navigateTo('wipstr://ana-sayfa')}
                        className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        Ana Sayfaya Dön
                      </button>
                    </div>
                  </div>
                ) : loading ? (
                  <div className="space-y-4">
                    <div className="h-7 w-2/3 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
                    <div className="h-4 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800/70" />
                    <div className="h-4 w-5/6 animate-pulse rounded bg-slate-100 dark:bg-slate-800/70" />
                    <div className="h-32 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800/70" />
                  </div>
                ) : renderMode === 'canli' && (engineResult.url.startsWith('http://') || engineResult.url.startsWith('https://')) ? (
                  (() => {
                    const useProxy =
                      preferProxyOverride !== null
                        ? preferProxyOverride
                        : hasFrameRestriction(engineResult.network.headers) ||
                          engineResult.url.startsWith('http://');
                    return (
                      <div
                        style={
                          viewportWidth < 1280
                            ? { maxWidth: `min(100%, ${viewportWidth}px)` }
                            : undefined
                        }
                        className="mx-auto w-full min-w-0 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 sm:px-3.5 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300">
                          <span>
                            {useProxy
                              ? 'Etkileşimli Mod (Pars Proxy · JS/API/Form Köprüsü)'
                              : 'Etkileşimli Mod (Doğrudan Web Çerçevesi)'}
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setLiveReloadNonce((n) => n + 1)}
                              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
                            >
                              <RotateCw className="h-3 w-3" />
                              <span>Yenile</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setPreferProxyOverride(!useProxy)}
                              className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
                            >
                              {useProxy ? 'Doğrudan Çerçeveyi Dene' : 'Pars Proxy ile Aç'}
                            </button>
                            <a
                              href={engineResult.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
                            >
                              <span>Yeni Sekme</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                            <button
                              type="button"
                              onClick={() => setRenderMode('motor')}
                              className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
                            >
                              Motor Görünümü
                            </button>
                          </div>
                        </div>
                        {useProxy ? (
                          <iframe
                            ref={proxyIframeRef}
                            key={`proxy-${engineResult.url}-${liveReloadNonce}`}
                            src={`/api/live-proxy?url=${encodeURIComponent(engineResult.url)}${liveReloadNonce > 0 ? '&bypass=1' : ''}`}
                            title={engineResult.analysis.title || engineResult.url}
                            sandbox="allow-scripts allow-forms allow-popups allow-modals"
                            className="h-[74vh] min-h-[580px] w-full rounded-md border border-slate-200 bg-white sm:h-[78vh] lg:h-[calc(100vh-235px)] lg:min-h-[720px] dark:border-slate-700"
                          />
                        ) : (
                          <iframe
                            key={`direct-${engineResult.url}-${liveReloadNonce}`}
                            src={engineResult.url}
                            title={engineResult.analysis.title || engineResult.url}
                            sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals"
                            referrerPolicy="no-referrer"
                            className="h-[74vh] min-h-[580px] w-full rounded-md border border-slate-200 bg-white sm:h-[78vh] lg:h-[calc(100vh-235px)] lg:min-h-[720px] dark:border-slate-700"
                          />
                        )}
                      </div>
                    );
                  })()
                ) : renderMode === 'motor' ? (
                  <div
                    style={
                      viewportWidth < 1280
                        ? { maxWidth: `min(100%, ${viewportWidth}px)` }
                        : undefined
                    }
                    className={
                      viewportWidth < 1280
                        ? 'mx-auto w-full min-w-0 rounded-md border border-dashed border-slate-300 p-2.5 sm:p-4 dark:border-slate-700'
                        : 'w-full min-w-0'
                    }
                  >
                    <ParsDocumentRenderer
                      documentNode={engineResult.document}
                      baseUrl={
                        engineResult.analysis.baseHref
                          ? resolveSafeUrl(engineResult.analysis.baseHref, engineResult.url).resolved ||
                            engineResult.url
                          : engineResult.url
                      }
                      selectedNodeId={selectedNodeId}
                      findQuery={findQuery}
                      analysis={engineResult.analysis}
                      statusCode={engineResult.network.statusCode}
                      contentType={engineResult.network.contentType}
                      rawText={engineResult.rawHtml}
                      onSelectNode={handleSelectNode}
                      onNavigate={(url, navOpts) => navigateTo(url, navOpts)}
                      onSearchInWipstr={(q) => {
                        setSearchQuery(q);
                        setView('arama');
                      }}
                      onOpenInteractive={() => setRenderMode('canli')}
                    />
                  </div>
                ) : renderMode === 'okuyucu' ? (
                  <article className="mx-auto max-w-2xl space-y-4">
                    <header className="border-b border-slate-200 pb-4 dark:border-slate-800">
                      <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
                        {engineResult.analysis.title}
                      </h1>
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span>{engineResult.analysis.wordCount} kelime</span>
                        <span aria-hidden="true">·</span>
                        <span>~{engineResult.analysis.readingTimeMinutes} dakika okuma</span>
                        <span aria-hidden="true">·</span>
                        <span>Metin oranı %{engineResult.analysis.textToHtmlRatio}</span>
                      </div>
                    </header>
                    {engineResult.analysis.readerParagraphs.length === 0 ? (
                      <p className="text-sm text-slate-500">
                        Bu belgede uzun paragraf metni tespit edilemedi. Motor Görünümü sekmesine geçebilirsiniz.
                      </p>
                    ) : (
                      engineResult.analysis.readerParagraphs.map((para, i) => (
                        <p
                          key={i}
                          className="text-base leading-relaxed text-slate-800 dark:text-slate-200"
                        >
                          {renderHighlightedText(para, findQuery)}
                        </p>
                      ))
                    )}
                  </article>
                ) : renderMode === 'kutu' ? (
                  <div className="space-y-5">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Layout Motoru tarafından <span className="font-mono font-semibold">{engineResult.viewportWidth}px</span> görünüm alanı için hesaplanan Flex/Grid ve Blok kutu geometrisi ({engineResult.analysis.layoutBoxCount} kutu). Kutulara tıklayarak CSSOM basamağını inceleyebilirsiniz.
                    </p>
                    <LayoutPaintBlueprint
                      box={engineResult.layoutTree}
                      viewportWidth={engineResult.viewportWidth}
                      selectedNodeId={selectedNodeId}
                      onSelectNode={handleSelectNode}
                    />
                    <div>
                      <h3 className="mb-2 font-display text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Kutu Ağacı Hiyerarşisi
                      </h3>
                      <LayoutWireframeRenderer
                        box={engineResult.layoutTree}
                        selectedNodeId={selectedNodeId}
                        onSelectNode={handleSelectNode}
                      />
                    </div>
                  </div>
                ) : (
                  <pre className="max-h-[600px] overflow-auto rounded-md border border-slate-200 bg-slate-50 p-4 font-mono text-xs leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
                    {engineResult.rawHtml}
                  </pre>
                )}
              </div>
            </section>

            {/* Right Inspector Drawer */}
            {showInspector && (
              <div className="min-w-0 lg:h-[calc(100vh-175px)] lg:min-h-[720px]">
                <InspectorPanel
                  result={engineResult}
                  activeTab={inspectorTab}
                  onTabChange={setInspectorTab}
                  selectedNodeId={selectedNodeId}
                  onSelectNode={handleSelectNode}
                  onNavigate={(url) => navigateTo(url)}
                />
              </div>
            )}
          </div>
        )}

        {view === 'analiz' && (
          <div className="space-y-6">
            {/* 4-column summary metric strip */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  label: 'Toplam Motor İşlemi',
                  value: `${engineResult.timings.totalEngineMs.toFixed(2)} ms`,
                  sub: `Tokenizer ${engineResult.timings.tokenizationMs.toFixed(2)} ms · CSSOM ${engineResult.timings.cssomMs.toFixed(2)} ms`,
                },
                {
                  label: 'Ağ ve Önbellek',
                  value: `${engineResult.network.totalNetworkMs.toFixed(1)} ms`,
                  sub: `${cacheLabel} · HTTP ${engineResult.network.statusCode} · ${(engineResult.network.byteLength / 1024).toFixed(1)} KB`,
                },
                {
                  label: 'DOM & CSSOM Ölçeği',
                  value: `${engineResult.analysis.domNodeCount} düğüm`,
                  sub: `Derinlik ${engineResult.analysis.maxDomDepth} · ${engineResult.analysis.cssRuleCount} kural · ${engineResult.analysis.cssVarCount} CSS var`,
                },
                {
                  label: 'Engellenen İzleyiciler',
                  value: `${engineResult.analysis.blockedTrackers.length} betik`,
                  sub: `${engineResult.analysis.links.length} bağlantı · ${engineResult.analysis.images.length} görsel`,
                },
              ].map((kpi) => (
                <div
                  key={kpi.label}
                  className="min-w-0 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {kpi.label}
                  </div>
                  <div className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {kpi.value}
                  </div>
                  <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-500">
                    {kpi.sub}
                  </div>
                </div>
              ))}
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="mb-3 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Yapısal Denetim &amp; Gizlilik Özeti
                </h2>
                <div className="space-y-2.5">
                  {engineResult.analysis.diagnostics.map((d, i) => (
                    <div
                      key={i}
                      className="rounded-md border border-slate-200 p-3 text-xs dark:border-slate-800"
                    >
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {d.title}
                      </div>
                      <div className="mt-0.5 text-slate-600 dark:text-slate-400">{d.detail}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    Tespit Edilen Kaynaklar &amp; İzleyiciler
                  </h2>
                  <span className="flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    <ShieldCheck className="h-4 w-4" />
                    Harici JS Çalıştırılmadı
                  </span>
                </div>
                {engineResult.analysis.resources.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Bu sayfada harici script veya stil dosyası referansı bulunmadı.
                  </p>
                ) : (
                  <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto text-xs dark:divide-slate-800">
                    {engineResult.analysis.resources.map((res, i) => (
                      <div key={i} className="flex items-center justify-between gap-3 py-2">
                        <div className="min-w-0 flex-1">
                          <span className="font-mono text-[11px] font-semibold uppercase text-slate-700 dark:text-slate-300">
                            {res.kind}
                          </span>
                          <div className="truncate font-mono text-[11px] text-slate-500">
                            {res.url}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 font-mono text-[11px] font-medium ${
                            res.isTracker
                              ? 'text-red-700 dark:text-red-400'
                              : 'text-slate-500'
                          }`}
                        >
                          {res.isTracker ? res.trackerVendor : 'Standart Kaynak'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {view === 'toplu' && (
          <BatchAnalyzerView
            onOpenInBrowser={(url) =>
              navigateTo(url, { pushHistory: true, switchToBrowser: true })
            }
          />
        )}

        {view === 'mimari' && <EngineLabView currentResult={engineResult} />}
      </main>

      <AccountModal
        open={accountOpen}
        onClose={() => {
          setAccountOpen(false);
          setAuthError(null);
          setAuthSuccess(null);
        }}
        account={wipstrAccount}
        authReady={authReady}
        authError={authError}
        authSuccess={authSuccess}
        signingIn={signingIn}
        onClearAuthFeedback={() => {
          setAuthError(null);
          setAuthSuccess(null);
        }}
        onLogin={handleWipstrLogin}
        onRegister={handleWipstrRegister}
        onLogout={handleWipstrLogout}
        mailState={mailState}
        directory={mailDirectory}
        onlineAddresses={onlineAddresses}
        typingPeers={typingPeers}
        onTypingChange={(toAddress, isTyping) => {
          mailSocketRef.current?.sendTyping(toAddress, isTyping);
        }}
        onMarkConversationRead={async (peerAddress) => {
          const next = await markWipstrConversationRead(peerAddress);
          setMailState(next);
        }}
        onRefreshMailbox={async () => {
          const next = await fetchWipstrMailbox();
          setMailState({
            inbox: next.inbox,
            sent: next.sent,
            unreadCount: next.unreadCount,
          });
          setMailDirectory(next.directory);
          if (next.onlineAddresses) {
            setOnlineAddresses(next.onlineAddresses);
          }
        }}
        onSendMail={async (toAddress, subject, body) => {
          const res = await sendWipstrMail({ toAddress, subject, body });
          setMailState({
            inbox: res.inbox,
            sent: res.sent,
            unreadCount: res.unreadCount,
          });
        }}
        onToggleMailFlags={async (id, patch) => {
          const next = await updateWipstrMailFlags(id, patch);
          setMailState(next);
        }}
        onDeleteMail={async (id) => {
          const next = await deleteWipstrMailMessage(id);
          setMailState(next);
        }}
        bookmarks={cloudBookmarks}
        historyItems={cloudHistory}
        darkMode={darkMode}
        viewportWidth={viewportWidth}
        onSavePreferences={async (themePref, vpPref) => {
          if (!wipstrAccount) return;
          const res = await saveWipstrAccountPreferences({
            theme: themePref,
            defaultViewport: vpPref,
          });
          setWipstrAccount(res.account);
        }}
        onOpenUrl={(url) => void navigateTo(url, { pushHistory: true, switchToBrowser: true })}
        onRemoveBookmark={(url) => {
          if (!wipstrAccount) return;
          void toggleWipstrBookmark('remove', url)
            .then((res) => setCloudBookmarks(res.bookmarks))
            .catch(() => {});
        }}
        onDeleteHistoryItem={(id) => {
          if (!wipstrAccount) return;
          void deleteWipstrHistoryItem(id)
            .then((res) => setCloudHistory(res.history))
            .catch(() => {});
        }}
        onClearHistory={async () => {
          if (!wipstrAccount) return;
          const res = await clearWipstrHistory();
          setCloudHistory(res.history);
        }}
        onClearServerCache={handleClearCache}
        cacheNotice={cacheNotice}
      />
    </div>
  );
}
