import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { BUILTIN_PAGES } from './src/engine/builtinPages.ts';
import { executeParsEngine } from './src/engine/runEngine.ts';
import {
  buildIndexedDocumentFromEngine,
  type IndexedDocument,
  WipstrSearchIndex,
} from './src/engine/searchEngine.ts';
import { BOOTSTRAP_SEED_URLS, SITE_CATALOG } from './src/engine/siteCatalog.ts';
import { unwrapRedirectWrapperUrl } from './src/engine/siteAdapters.ts';
import type { BatchUrlSummary, NetworkMetrics } from './src/engine/types.ts';
import { verifySessionToken, WipstrMailStore } from './src/server/wipstrMailStore.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MAX_HTML_BYTES = 4 * 1024 * 1024;
const MAX_CSS_BYTES = 400 * 1024;
const MAX_MEDIA_BYTES = 4 * 1024 * 1024;
const MAX_RESOURCE_BYTES = 4 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 12000;
const CACHE_TTL_MS = 3 * 60 * 1000;
const MAX_CACHE_ENTRIES = 80;

interface CacheEntry {
  rawHtml: string;
  externalCssList: string[];
  network: NetworkMetrics;
  storedAt: number;
}

const memoryCache = new Map<string, CacheEntry>();
const searchIndex = new WipstrSearchIndex();
const DATA_DIR = path.resolve(__dirname, '.wipstr-data');
const INDEX_FILE = path.resolve(DATA_DIR, 'search-index.json');
const LEGACY_INDEX_FILE = path.resolve(__dirname, '.pars-data', 'search-index.json');
const mailStore = new WipstrMailStore(DATA_DIR);

function seedBuiltinSearchDocs(): void {
  const builtinDocs: IndexedDocument[] = Object.values(BUILTIN_PAGES).map((page) => {
    const byteLength = Buffer.byteLength(page.html, 'utf8');
    const result = executeParsEngine({
      url: page.url,
      rawHtml: page.html,
      network: {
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
        headers: {},
        externalCssUrls: [],
      },
    });
    return buildIndexedDocumentFromEngine(result, result.timings.totalEngineMs);
  });
  searchIndex.upsertMany(builtinDocs);
}

function seedCatalogStubs(): void {
  const catalogDocs: IndexedDocument[] = SITE_CATALOG.map((entry) => {
    let domain = entry.url;
    try {
      domain = new URL(entry.url).hostname.replace(/^www\./, '');
    } catch {
      // ignore
    }
    return {
      url: entry.url,
      domain,
      title: entry.title,
      description: entry.summary,
      headings: [entry.title],
      bodyText: `${entry.title} ${domain} ${entry.summary}`,
      wordCount: 24,
      outLinks: [],
      inLinkCount: 2,
      indexedAt: Date.now(),
      crawlMs: 0,
      sourceType: 'canli-web',
      trackerCount: 0,
    };
  });
  searchIndex.upsertDiscoveredDocuments(catalogDocs);
}

async function loadPersistedSearchIndex(): Promise<void> {
  seedBuiltinSearchDocs();
  seedCatalogStubs();
  for (const candidate of [INDEX_FILE, LEGACY_INDEX_FILE]) {
    try {
      const raw = await fs.readFile(candidate, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const validDocs = parsed.filter(
          (d): d is IndexedDocument =>
            Boolean(d && typeof d.url === 'string' && typeof d.title === 'string' && typeof d.bodyText === 'string')
        );
        if (validDocs.length > 0) {
          searchIndex.upsertMany(validDocs);
          break;
        }
      }
    } catch {
      // No persisted index at this path
    }
  }
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;
function schedulePersistSearchIndex(): void {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(async () => {
    try {
      await fs.mkdir(DATA_DIR, { recursive: true });
      const externalDocs = searchIndex
        .getAllDocuments()
        .filter((d) => d.sourceType === 'canli-web')
        .slice(0, 2000);
      await fs.writeFile(INDEX_FILE, JSON.stringify(externalDocs), 'utf8');
    } catch {
      // Ignore disk write issues in read-only environments
    }
  }, 400);
}

function hasRobotsNoIndex(html: string): boolean {
  const headSlice = html.slice(0, 16_000);
  return /<meta\b[^>]*name=["']?robots["']?[^>]*content=["'][^"']*noindex/i.test(headSlice);
}

function indexFetchedHtml(
  url: string,
  rawHtml: string,
  externalCssList: string[],
  network: NetworkMetrics
): void {
  if (network.statusCode < 200 || network.statusCode >= 400) return;
  if (hasRobotsNoIndex(rawHtml)) return;
  try {
    const result = executeParsEngine({ url, rawHtml, externalCssList, network });
    const doc = buildIndexedDocumentFromEngine(
      result,
      Number((network.totalNetworkMs + result.timings.totalEngineMs).toFixed(2))
    );
    searchIndex.upsertDocument(doc);
    schedulePersistSearchIndex();
  } catch {
    // Non-fatal indexing error
  }
}

function isPrivateOrBlockedIp(ip: string): boolean {
  const cleaned = ip.replace(/^::ffff:/i, '');
  if (net.isIPv4(cleaned)) {
    const parts = cleaned.split('.').map((n) => Number.parseInt(n, 10));
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a >= 224) return true; // multicast/reserved
    return false;
  }

  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    if (/^fe[89ab][0-9a-f]:/i.test(lower) || lower.startsWith('fc') || lower.startsWith('fd')) return true;
    return false;
  }

  return true;
}

async function assertSafePublicUrl(rawInput: string): Promise<{ url: URL; dnsLookupMs: number }> {
  let normalized = rawInput.trim();
  if (!/^https?:\/\//i.test(normalized)) {
    normalized = `https://${normalized}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error('Geçersiz URL biçimi.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Yalnızca HTTP ve HTTPS protokolleri desteklenir.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Yerel ağ veya dahili adreslere erişim güvenlik nedeniyle engellendi.');
  }

  if (net.isIP(host)) {
    if (isPrivateOrBlockedIp(host)) {
      throw new Error('Özel veya yerel IP adreslerine erişim engellendi.');
    }
    return { url: parsed, dnsLookupMs: 0 };
  }

  const dnsStart = performance.now();
  let records: { address: string; family: number }[];
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    throw new Error(`Alan adı DNS üzerinden çözümlenemedi: ${host}`);
  }
  const dnsLookupMs = Number((performance.now() - dnsStart).toFixed(2));

  if (!records || records.length === 0) {
    throw new Error(`DNS kaydı bulunamadı: ${host}`);
  }

  for (const rec of records) {
    if (isPrivateOrBlockedIp(rec.address)) {
      throw new Error('Hedef alan adı özel veya yerel bir IP adresine çözümlendi.');
    }
  }

  return { url: parsed, dnsLookupMs };
}

function detectCharsetLabel(contentTypeHeader: string | null, rawBuffer: Buffer): string {
  const normalize = (raw: string): string => {
    const lower = raw.trim().toLowerCase().replace(/['"]/g, '');
    if (lower === 'iso-8859-9' || lower === 'latin5' || lower === 'cp1254') return 'windows-1254';
    if (lower === 'iso-8859-1' || lower === 'latin1') return 'windows-1252';
    return lower;
  };

  if (contentTypeHeader) {
    const ctMatch = contentTypeHeader.match(/charset\s*=\s*([^\s;]+)/i);
    if (ctMatch?.[1]) {
      return normalize(ctMatch[1]);
    }
  }

  const headAscii = rawBuffer.subarray(0, 2048).toString('latin1');
  const metaCharset = headAscii.match(/<meta\b[^>]*charset\s*=\s*["']?\s*([a-zA-Z0-9_-]+)/i);
  if (metaCharset?.[1]) {
    return normalize(metaCharset[1]);
  }
  const httpEquiv = headAscii.match(/content\s*=\s*["'][^"']*charset\s*=\s*([a-zA-Z0-9_-]+)/i);
  if (httpEquiv?.[1]) {
    return normalize(httpEquiv[1]);
  }
  return 'utf-8';
}

function decodeBufferWithCharset(rawBuffer: Buffer, contentTypeHeader: string | null): string {
  const charset = detectCharsetLabel(contentTypeHeader, rawBuffer);
  if (charset === 'utf-8' || charset === 'utf8') {
    return rawBuffer.toString('utf8');
  }
  try {
    return new TextDecoder(charset).decode(rawBuffer);
  } catch {
    return rawBuffer.toString('utf8');
  }
}

async function readStreamWithLimit(response: Response, maxBytes: number): Promise<{ buffer: Buffer; byteLength: number }> {
  if (!response.body) {
    const ab = await response.arrayBuffer();
    const buf = Buffer.from(ab);
    if (buf.byteLength > maxBytes) {
      return { buffer: buf.subarray(0, maxBytes), byteLength: maxBytes };
    }
    return { buffer: buf, byteLength: buf.byteLength };
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        const remaining = maxBytes - (total - value.byteLength);
        if (remaining > 0) {
          chunks.push(value.subarray(0, remaining));
        }
        await reader.cancel().catch(() => undefined);
        total = maxBytes;
        break;
      }
      chunks.push(value);
    }
  }

  const merged = Buffer.concat(chunks);
  return { buffer: merged, byteLength: total };
}

function storeSetCookies(
  cookieJar: Map<string, Map<string, string>>,
  hostname: string,
  responseHeaders: Headers
): void {
  const hostKey = hostname.toLowerCase().replace(/^www\./, '');
  let rawCookies: string[] = [];
  if (typeof (responseHeaders as unknown as { getSetCookie?: () => string[] }).getSetCookie === 'function') {
    rawCookies = (responseHeaders as unknown as { getSetCookie: () => string[] }).getSetCookie();
  } else {
    const single = responseHeaders.get('set-cookie');
    if (single) rawCookies = [single];
  }
  if (rawCookies.length === 0) return;

  let jar = cookieJar.get(hostKey);
  if (!jar) {
    jar = new Map<string, string>();
    cookieJar.set(hostKey, jar);
  }
  for (const headerLine of rawCookies) {
    const pair = headerLine.split(';')[0]?.trim();
    if (!pair) continue;
    const eqIdx = pair.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = pair.slice(0, eqIdx).trim();
    const val = pair.slice(eqIdx + 1).trim();
    if (name) jar.set(name, val);
  }
}

function buildCookieHeader(cookieJar: Map<string, Map<string, string>>, hostname: string): string {
  const hostKey = hostname.toLowerCase().replace(/^www\./, '');
  const jar = cookieJar.get(hostKey);
  if (!jar || jar.size === 0) return '';
  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function extractMetaRefreshTarget(html: string, baseUrl: string): string | null {
  const headSlice = html.slice(0, 16_000);
  const metaMatches = headSlice.match(/<meta\b[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*>/gi);
  if (metaMatches) {
    for (const tag of metaMatches) {
      const contentMatch = tag.match(/content\s*=\s*["']([^"']+)["']/i);
      if (!contentMatch?.[1]) continue;
      const content = contentMatch[1].trim();
      const delayMatch = content.match(/^(\d+(?:\.\d+)?)/);
      const delay = delayMatch ? Number.parseFloat(delayMatch[1]) : 0;
      if (delay > 3) continue;
      const urlMatch = content.match(/url\s*=\s*['"]?([^'";\s]+)/i);
      if (!urlMatch?.[1]) continue;
      try {
        const resolved = new URL(urlMatch[1].trim(), baseUrl);
        if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
          return resolved.toString();
        }
      } catch {
        // ignore invalid meta refresh URL
      }
    }
  }
  const firstSlice = html.slice(0, 12_000);
  if (firstSlice.length < 12_000 && !/<article|<main|<h1/i.test(firstSlice)) {
    const jsRedirect = firstSlice.match(
      /(?:window\.)?location(?:\.href)?\s*=\s*["']([^"']+)["']|location\.replace\(\s*["']([^"']+)["']\s*\)/i
    );
    const rawTarget = jsRedirect?.[1] || jsRedirect?.[2];
    if (rawTarget && !rawTarget.startsWith('javascript:')) {
      try {
        const resolved = new URL(rawTarget.trim(), baseUrl);
        if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
          return resolved.toString();
        }
      } catch {
        // ignore
      }
    }
  }
  return null;
}

type FetchHttpMethod = 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

async function safeFetchWithRedirects(
  inputUrl: string,
  acceptHeader: string,
  maxBytes: number,
  options: {
    followMetaRefresh?: boolean;
    binary?: boolean;
    method?: FetchHttpMethod;
    encodedBody?: string | Buffer;
    contentType?: string;
    referer?: string;
    origin?: string;
  } = {}
): Promise<{
  finalUrl: string;
  statusCode: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  buffer?: Buffer;
  byteLength: number;
  dnsLookupMs: number;
  ttfbMs: number;
  downloadMs: number;
  totalNetworkMs: number;
}> {
  const { followMetaRefresh = false, binary = false } = options;
  let currentUrl = inputUrl;
  let currentMethod: FetchHttpMethod = options.method || 'GET';
  const hasPayload = currentMethod !== 'GET' && currentMethod !== 'HEAD';
  let currentBody: string | Buffer | undefined = hasPayload ? options.encodedBody : undefined;
  let totalDnsMs = 0;
  let metaRefreshCount = 0;
  const visitedUrls = new Set<string>();
  const cookieJar = new Map<string, Map<string, string>>();
  const networkStart = performance.now();

  for (let hop = 0; hop <= 10; hop++) {
    const { url, dnsLookupMs } = await assertSafePublicUrl(currentUrl);
    const normalizedStep = url.toString();
    if (currentMethod === 'GET' && visitedUrls.has(normalizedStep) && hop > 0) {
      throw new Error('Döngüsel yönlendirme tespit edildi.');
    }
    visitedUrls.add(normalizedStep);
    totalDnsMs += dnsLookupMs;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const reqStart = performance.now();
      const cookieHeader = buildCookieHeader(cookieJar, url.hostname);
      const buildHeaders = (profile: 'chrome' | 'firefox' | 'mobile'): Record<string, string> => {
        const base: Record<string, string> =
          profile === 'chrome'
            ? {
                'User-Agent':
                  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',
                Accept: acceptHeader,
                'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
                'Cache-Control': 'no-cache',
                'Upgrade-Insecure-Requests': '1',
                'Sec-CH-UA': '"Chromium";v="133", "Google Chrome";v="133", "Not:A-Brand";v="24"',
                'Sec-CH-UA-Mobile': '?0',
                'Sec-CH-UA-Platform': '"Windows"',
                'Sec-Fetch-Dest': binary ? 'empty' : 'document',
                'Sec-Fetch-Mode': binary ? 'cors' : 'navigate',
                'Sec-Fetch-Site': options.referer ? 'same-origin' : 'none',
                ...(binary ? {} : { 'Sec-Fetch-User': '?1' }),
              }
            : profile === 'firefox'
            ? {
                'User-Agent':
                  'Mozilla/5.0 (X11; Linux x86_64; rv:134.0) Gecko/20100101 Firefox/134.0',
                Accept: acceptHeader,
                'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.6',
                'Cache-Control': 'no-cache',
                'Upgrade-Insecure-Requests': '1',
                'Sec-Fetch-Dest': binary ? 'empty' : 'document',
                'Sec-Fetch-Mode': binary ? 'cors' : 'navigate',
                'Sec-Fetch-Site': 'cross-site',
              }
            : {
                'User-Agent':
                  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
                Accept: acceptHeader,
                'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
              };
        if (cookieHeader) {
          base.Cookie = cookieHeader;
        }
        if (options.referer) {
          base.Referer = options.referer;
        }
        const canMutate = currentMethod !== 'GET' && currentMethod !== 'HEAD';
        if (canMutate) {
          base['Content-Type'] = options.contentType || 'application/x-www-form-urlencoded';
          base.Origin = options.origin || url.origin;
          if (!base.Referer) {
            base.Referer = `${url.origin}/`;
          }
        }
        return base;
      };

      const canSendBody = currentMethod !== 'GET' && currentMethod !== 'HEAD';
      const requestBody: BodyInit | undefined = canSendBody
        ? Buffer.isBuffer(currentBody)
          ? new Uint8Array(currentBody)
          : currentBody
        : undefined;
      let response = await fetch(normalizedStep, {
        method: currentMethod,
        body: requestBody,
        redirect: 'manual',
        signal: controller.signal,
        headers: buildHeaders('chrome'),
      });
      storeSetCookies(cookieJar, url.hostname, response.headers);

      if ([401, 403, 406, 429, 503].includes(response.status)) {
        await response.body?.cancel().catch(() => undefined);
        const refreshedCookie = buildCookieHeader(cookieJar, url.hostname);
        const ffHeaders = buildHeaders('firefox');
        if (refreshedCookie) ffHeaders.Cookie = refreshedCookie;
        if (!ffHeaders.Referer) ffHeaders.Referer = `${url.origin}/`;
        response = await fetch(normalizedStep, {
          method: currentMethod,
          body: requestBody,
          redirect: 'manual',
          signal: controller.signal,
          headers: ffHeaders,
        });
        storeSetCookies(cookieJar, url.hostname, response.headers);

        if ([401, 403, 406, 429, 503].includes(response.status)) {
          await response.body?.cancel().catch(() => undefined);
          const mobileHeaders = buildHeaders('mobile');
          const nextCookie = buildCookieHeader(cookieJar, url.hostname);
          if (nextCookie) mobileHeaders.Cookie = nextCookie;
          response = await fetch(normalizedStep, {
            method: currentMethod,
            body: requestBody,
            redirect: 'manual',
            signal: controller.signal,
            headers: mobileHeaders,
          });
          storeSetCookies(cookieJar, url.hostname, response.headers);
        }
      }
      const ttfbMs = Number((performance.now() - reqStart).toFixed(2));

      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel().catch(() => undefined);
        const location = response.headers.get('location');
        if (!location) {
          throw new Error(`Yönlendirme hedefi eksik (HTTP ${response.status}).`);
        }
        if (response.status !== 307 && response.status !== 308) {
          currentMethod = currentMethod === 'HEAD' ? 'HEAD' : 'GET';
          currentBody = undefined;
        }
        currentUrl = new URL(location, url).toString();
        continue;
      }

      const dlStart = performance.now();
      const { buffer, byteLength } =
        currentMethod === 'HEAD'
          ? { buffer: Buffer.alloc(0), byteLength: 0 }
          : await readStreamWithLimit(response, maxBytes);
      const downloadMs = Number((performance.now() - dlStart).toFixed(2));

      if (binary) {
        const headers: Record<string, string> = {};
        for (const key of ['content-type', 'cache-control']) {
          const val = response.headers.get(key);
          if (val) headers[key] = val;
        }
        return {
          finalUrl: normalizedStep,
          statusCode: response.status,
          statusText: response.statusText || 'OK',
          headers,
          body: '',
          buffer,
          byteLength,
          dnsLookupMs: Number(totalDnsMs.toFixed(2)),
          ttfbMs,
          downloadMs,
          totalNetworkMs: Number((performance.now() - networkStart).toFixed(2)),
        };
      }

      const contentType = response.headers.get('content-type');
      const text = decodeBufferWithCharset(buffer, contentType);

      if (
        followMetaRefresh &&
        metaRefreshCount < 2 &&
        response.status >= 200 &&
        response.status < 300 &&
        (!contentType || /html/i.test(contentType))
      ) {
        const refreshTarget = extractMetaRefreshTarget(text, normalizedStep);
        if (refreshTarget && !visitedUrls.has(refreshTarget)) {
          metaRefreshCount++;
          currentUrl = refreshTarget;
          continue;
        }
      }

      const totalNetworkMs = Number((performance.now() - networkStart).toFixed(2));
      const headers: Record<string, string> = {};
      for (const key of [
        'content-type',
        'cache-control',
        'server',
        'content-encoding',
        'x-frame-options',
        'content-security-policy',
      ]) {
        const val = response.headers.get(key);
        if (val) headers[key] = val;
      }

      return {
        finalUrl: normalizedStep,
        statusCode: response.status,
        statusText: response.statusText || 'OK',
        headers,
        body: text,
        byteLength,
        dnsLookupMs: Number(totalDnsMs.toFixed(2)),
        ttfbMs,
        downloadMs,
        totalNetworkMs,
      };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('Uzak sunucu zaman aşımına uğradı (12 sn).');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('Çok fazla yönlendirme (maksimum 10 adım aşıldı).');
}

function extractStylesheetLinks(html: string, baseUrl: string): string[] {
  const baseMatch = html.slice(0, 12_000).match(/<base\b[^>]*href=["']([^"']+)["']/i);
  let effectiveBase = baseUrl;
  if (baseMatch?.[1]) {
    try {
      const resolvedBase = new URL(baseMatch[1], baseUrl);
      if (resolvedBase.protocol === 'http:' || resolvedBase.protocol === 'https:') {
        effectiveBase = resolvedBase.toString();
      }
    } catch {
      // ignore invalid base href
    }
  }

  const urls: string[] = [];
  const seen = new Set<string>();
  const linkRegex = /<link\b[^>]*rel=["']?[^"']*stylesheet[^"']*["']?[^>]*>/gi;
  const hrefRegex = /href=["']([^"']+)["']/i;
  let match: RegExpExecArray | null;
  while ((match = linkRegex.exec(html)) !== null) {
    if (/media=["']?print["']?/i.test(match[0])) continue;
    const hrefMatch = hrefRegex.exec(match[0]);
    if (hrefMatch?.[1]) {
      try {
        const resolved = new URL(hrefMatch[1], effectiveBase);
        if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
          const str = resolved.toString();
          if (!seen.has(str)) {
            seen.add(str);
            urls.push(str);
          }
        }
      } catch {
        // ignore invalid href
      }
    }
    if (urls.length >= 4) break;
  }
  return urls;
}

function setCacheEntry(key: string, entry: CacheEntry): void {
  if (memoryCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey) memoryCache.delete(oldestKey);
  }
  memoryCache.set(key, entry);
}

function isSecurityBlockError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return (
    err.message.includes('engellendi') ||
    err.message.includes('özel veya yerel') ||
    err.message.includes('protokolleri desteklenir')
  );
}

async function fetchDocumentForEngine(
  targetUrl: string,
  bypassCache = false,
  requestOptions: { method?: 'GET' | 'POST'; formBody?: Record<string, string> } = {}
): Promise<{ rawHtml: string; externalCssList: string[]; network: NetworkMetrics }> {
  const isPost = requestOptions.method === 'POST';
  let primaryUrl = targetUrl.trim();
  if (!/^https?:\/\//i.test(primaryUrl)) {
    primaryUrl = `https://${primaryUrl}`;
  }

  const candidates: string[] = [primaryUrl];
  if (!isPost) {
    try {
      const parsedCandidate = new URL(primaryUrl);
      const host = parsedCandidate.hostname;
      if (host && !net.isIP(host) && !host.startsWith('www.')) {
        const withWww = new URL(parsedCandidate.toString());
        withWww.hostname = `www.${host}`;
        candidates.push(withWww.toString());
        if (parsedCandidate.protocol === 'https:') {
          const httpWww = new URL(withWww.toString());
          httpWww.protocol = 'http:';
          candidates.push(httpWww.toString());
        }
      }
      if (parsedCandidate.protocol === 'https:') {
        const httpPlain = new URL(parsedCandidate.toString());
        httpPlain.protocol = 'http:';
        candidates.push(httpPlain.toString());
      }
    } catch {
      // will be rejected by assertSafePublicUrl cleanly
    }
  }

  const cacheKey = candidates[0];
  if (!bypassCache && !isPost) {
    const cached = memoryCache.get(cacheKey);
    if (cached && Date.now() - cached.storedAt < CACHE_TTL_MS) {
      return {
        rawHtml: cached.rawHtml,
        externalCssList: cached.externalCssList,
        network: {
          ...cached.network,
          cacheStatus: 'ONBELLEK_HIT',
          totalNetworkMs: 0.2,
          dnsLookupMs: 0,
          ttfbMs: 0.1,
          downloadMs: 0.1,
        },
      };
    }
  }

  let encodedBody: string | undefined;
  if (isPost && requestOptions.formBody) {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(requestOptions.formBody).slice(0, 40)) {
      params.append(k, String(v).slice(0, 2000));
    }
    encodedBody = params.toString();
  }

  let pageRes: Awaited<ReturnType<typeof safeFetchWithRedirects>> | null = null;
  let lastError: unknown = null;
  for (const candidate of candidates) {
    try {
      pageRes = await safeFetchWithRedirects(
        candidate,
        'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        MAX_HTML_BYTES,
        {
          followMetaRefresh: true,
          method: isPost ? 'POST' : 'GET',
          encodedBody,
        }
      );
      break;
    } catch (err) {
      lastError = err;
      if (isSecurityBlockError(err)) {
        throw err;
      }
    }
  }

  if (!pageRes) {
    throw lastError instanceof Error ? lastError : new Error('Bağlantı kurulamadı.');
  }

  const contentType = pageRes.headers['content-type'] || 'text/html';
  const isHtml = /html|xhtml/i.test(contentType) || !contentType.includes('/');
  const externalCssUrls = isHtml ? extractStylesheetLinks(pageRes.body, pageRes.finalUrl) : [];
  const externalCssList: string[] = [];

  if (externalCssUrls.length > 0) {
    const cssResults = await Promise.allSettled(
      externalCssUrls.map((cssUrl) =>
        safeFetchWithRedirects(cssUrl, 'text/css,*/*;q=0.1', MAX_CSS_BYTES)
      )
    );
    for (const r of cssResults) {
      if (r.status === 'fulfilled' && r.value.statusCode >= 200 && r.value.statusCode < 400) {
        externalCssList.push(r.value.body);
      }
    }
  }

  const network: NetworkMetrics = {
    requestedUrl: targetUrl,
    finalUrl: pageRes.finalUrl,
    statusCode: pageRes.statusCode,
    statusText: pageRes.statusText,
    contentType: pageRes.headers['content-type'] || 'text/html',
    dnsLookupMs: pageRes.dnsLookupMs,
    ttfbMs: pageRes.ttfbMs,
    downloadMs: pageRes.downloadMs,
    totalNetworkMs: pageRes.totalNetworkMs,
    byteLength: pageRes.byteLength,
    cacheStatus: 'CANLI_AG',
    headers: pageRes.headers,
    externalCssUrls,
  };

  setCacheEntry(cacheKey, {
    rawHtml: pageRes.body,
    externalCssList,
    network,
    storedAt: Date.now(),
  });

  return { rawHtml: pageRes.body, externalCssList, network };
}

const liveDiscoveryCache = new Map<string, number>();

function decodeBasicHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number.parseInt(dec, 10) || 32))
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => String.fromCharCode(Number.parseInt(hex, 16) || 32));
}

function stripTagsClean(htmlFragment: string): string {
  return decodeBasicHtmlEntities(htmlFragment.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

async function discoverLiveWebResults(rawQuery: string, forceRefresh = false): Promise<number> {
  const cleanQ = rawQuery
    .replace(/site:[^\s]+/gi, ' ')
    .replace(/"([^"]+)"/g, '$1')
    .replace(/(?:^|\s)-[a-zA-ZçğıöşüÇĞİÖŞÜâîûÂÎÛ0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleanQ.length < 2) return 0;

  const cacheKey = cleanQ.toLocaleLowerCase('tr-TR');
  const lastFetched = liveDiscoveryCache.get(cacheKey);
  if (!forceRefresh && lastFetched && Date.now() - lastFetched < 5 * 60 * 1000) {
    return 0;
  }

  const discoveredDocs: IndexedDocument[] = [];
  const seenUrls = new Set<string>();
  const now = Date.now();

  try {
    const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(cleanQ)}`;
    const ddgRes = await Promise.race([
      safeFetchWithRedirects(
        ddgUrl,
        'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        512 * 1024
      ),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Live discovery timeout')), 5000)
      ),
    ]);

    if (ddgRes.statusCode >= 200 && ddgRes.statusCode < 400 && ddgRes.body) {
      const linkRegex = /<a\b[^>]*class=["'][^"']*result__a[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
      const snippetRegex = /<(?:a|div|span)\b[^>]*class=["'][^"']*result__snippet[^"']*["'][^>]*>([\s\S]*?)<\/(?:a|div|span)>/gi;

      const snippets: { index: number; text: string }[] = [];
      let sMatch: RegExpExecArray | null;
      while ((sMatch = snippetRegex.exec(ddgRes.body)) !== null) {
        snippets.push({ index: sMatch.index, text: stripTagsClean(sMatch[1]) });
      }

      let match: RegExpExecArray | null;
      let snippetCursor = 0;
      while ((match = linkRegex.exec(ddgRes.body)) !== null) {
        const rawHref = decodeBasicHtmlEntities(match[1]);
        const title = stripTagsClean(match[2]);
        let resolvedHref = rawHref;
        if (resolvedHref.startsWith('//')) {
          resolvedHref = `https:${resolvedHref}`;
        } else if (resolvedHref.startsWith('/')) {
          resolvedHref = `https://html.duckduckgo.com${resolvedHref}`;
        }
        const finalUrl = unwrapRedirectWrapperUrl(resolvedHref);

        while (snippetCursor < snippets.length && snippets[snippetCursor].index < match.index) {
          snippetCursor++;
        }
        const snippet =
          snippetCursor < snippets.length && snippets[snippetCursor].index - match.index < 1800
            ? snippets[snippetCursor].text
            : '';

        try {
          const parsed = new URL(finalUrl);
          if (
            (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
            !parsed.hostname.includes('duckduckgo.com') &&
            !seenUrls.has(parsed.toString()) &&
            title
          ) {
            const cleanUrl = parsed.toString();
            seenUrls.add(cleanUrl);
            const domain = parsed.hostname.replace(/^www\./, '');
            discoveredDocs.push({
              url: cleanUrl,
              domain,
              title,
              description: snippet,
              headings: [title],
              bodyText: `${title} ${snippet} ${cleanQ} ${domain}`.trim(),
              wordCount: Math.max(12, `${title} ${snippet}`.split(/\s+/).length),
              outLinks: [],
              inLinkCount: 1,
              indexedAt: now,
              crawlMs: ddgRes.totalNetworkMs,
              sourceType: 'canli-web',
              trackerCount: 0,
            });
          }
        } catch {
          // skip malformed URL
        }
        if (discoveredDocs.length >= 20) break;
      }
    }
  } catch {
    // Non-fatal; fallback below
  }

  // Fallback / enrichment via Wikipedia TR Opensearch if few live web hits
  if (discoveredDocs.length < 5) {
    try {
      const wikiUrl = `https://tr.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(cleanQ)}&limit=5&format=json`;
      const wikiRes = await Promise.race([
        safeFetchWithRedirects(wikiUrl, 'application/json,*/*;q=0.8', 128 * 1024),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Wiki discovery timeout')), 3500)
        ),
      ]);
      if (wikiRes.statusCode === 200 && wikiRes.body) {
        const parsed = JSON.parse(wikiRes.body);
        if (Array.isArray(parsed) && Array.isArray(parsed[1]) && Array.isArray(parsed[3])) {
          const titles: string[] = parsed[1];
          const descs: string[] = Array.isArray(parsed[2]) ? parsed[2] : [];
          const urls: string[] = parsed[3];
          for (let i = 0; i < urls.length; i++) {
            const target = urls[i];
            const title = titles[i] || target;
            const desc = descs[i] || `${title} — Vikipedi Özgür Ansiklopedi maddesi`;
            if (typeof target === 'string' && target.startsWith('http') && !seenUrls.has(target)) {
              seenUrls.add(target);
              discoveredDocs.push({
                url: target,
                domain: 'tr.wikipedia.org',
                title: `${title} — Vikipedi`,
                description: desc,
                headings: [title],
                bodyText: `${title} ${desc} ${cleanQ}`.trim(),
                wordCount: 20,
                outLinks: [],
                inLinkCount: 2,
                indexedAt: now,
                crawlMs: wikiRes.totalNetworkMs,
                sourceType: 'canli-web',
                trackerCount: 0,
              });
            }
          }
        }
      }
    } catch {
      // Non-fatal
    }
  }

  liveDiscoveryCache.set(cacheKey, Date.now());
  if (liveDiscoveryCache.size > 200) {
    const oldest = liveDiscoveryCache.keys().next().value;
    if (oldest) liveDiscoveryCache.delete(oldest);
  }

  if (discoveredDocs.length > 0) {
    const added = searchIndex.upsertDiscoveredDocuments(discoveredDocs);
    if (added > 0) {
      schedulePersistSearchIndex();
    }
    return added;
  }
  return 0;
}

async function bootstrapPopularWebsitesInBackground(): Promise<void> {
  const existingRichDocs = searchIndex
    .getAllDocuments()
    .filter((d) => d.sourceType === 'canli-web' && d.wordCount >= 60).length;
  if (existingRichDocs >= 10) return;

  for (let i = 0; i < BOOTSTRAP_SEED_URLS.length; i += 4) {
    const batch = BOOTSTRAP_SEED_URLS.slice(i, i + 4);
    const settled = await Promise.allSettled(
      batch.map(async (targetUrl) => {
        const start = performance.now();
        const { rawHtml, externalCssList, network } = await fetchDocumentForEngine(targetUrl, false);
        if (network.statusCode < 200 || network.statusCode >= 400 || hasRobotsNoIndex(rawHtml)) {
          return null;
        }
        const result = executeParsEngine({
          url: network.finalUrl,
          rawHtml,
          externalCssList,
          network,
        });
        const crawlMs = Number((performance.now() - start).toFixed(2));
        return buildIndexedDocumentFromEngine(result, crawlMs);
      })
    );
    const readyDocs = settled
      .filter((r): r is PromiseFulfilledResult<IndexedDocument | null> => r.status === 'fulfilled' && r.value !== null)
      .map((r) => r.value as IndexedDocument);
    if (readyDocs.length > 0) {
      searchIndex.upsertMany(readyDocs);
      schedulePersistSearchIndex();
    }
  }
}

function parseCookies(headerValue: string | undefined): Record<string, string> {
  if (!headerValue) return {};
  const result: Record<string, string> = {};
  for (const part of headerValue.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

function setWipstrSessionCookie(req: express.Request, res: express.Response, token: string | null): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    `wipstr_session=${token ? encodeURIComponent(token) : ''}`,
    'Path=/',
    'HttpOnly',
    token ? 'Max-Age=604800' : 'Max-Age=0',
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function isSameOriginMutationAllowed(req: express.Request): boolean {
  const hasCustomHeader = req.get('x-requested-with') === 'WipstrMail';
  const originHeader = req.get('origin');
  const hostHeader = req.get('x-forwarded-host') || req.get('host');
  if (originHeader && hostHeader) {
    try {
      const originHost = new URL(originHeader).host;
      if (originHost !== hostHeader) {
        return false;
      }
    } catch {
      return false;
    }
  }
  return hasCustomHeader || Boolean(req.get('authorization')?.startsWith('Bearer '));
}

function extractVerifiedSession(req: express.Request): { accountId: string; address: string; viaCookie: boolean } | null {
  const authHeader = req.get('authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearerToken = authHeader.slice(7).trim();
    const verified = verifySessionToken(bearerToken);
    if (verified) return { ...verified, viaCookie: false };
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies.wipstr_session;
  const verified = verifySessionToken(cookieToken);
  if (verified) return { ...verified, viaCookie: true };
  return null;
}

async function startServer() {
  await loadPersistedSearchIndex();
  await mailStore.load();
  const app = express();
  app.set('trust proxy', 1);
  const jsonParser = express.json({ limit: '256kb' });
  app.use((req, res, next) => {
    if (req.path === '/api/live-resource') {
      next();
      return;
    }
    jsonParser(req, res, next);
  });

  const httpServer = http.createServer(app);
  const mailWss = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 });
  const socketsByAddress = new Map<string, Set<WebSocket>>();
  const socketIdentity = new WeakMap<WebSocket, { accountId: string; address: string }>();

  const getOnlineAddresses = (): string[] => Array.from(socketsByAddress.keys());

  const sendWsJson = (ws: WebSocket, payload: unknown): void => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  };

  const pushToAddress = (address: string, payload: unknown): void => {
    const group = socketsByAddress.get(address);
    if (!group) return;
    for (const client of group) {
      sendWsJson(client, payload);
    }
  };

  const broadcastAllSockets = (payload: unknown, excludeAddress?: string): void => {
    for (const [addr, group] of socketsByAddress.entries()) {
      if (excludeAddress && addr === excludeAddress) continue;
      for (const client of group) {
        sendWsJson(client, payload);
      }
    }
  };

  const broadcastPresence = (): void => {
    broadcastAllSockets({
      type: 'presence:update',
      onlineAddresses: getOnlineAddresses(),
    });
  };

  const attachSocketIdentity = (ws: WebSocket, accountId: string, address: string): void => {
    const prev = socketIdentity.get(ws);
    if (prev && prev.address === address) return;
    socketIdentity.set(ws, { accountId, address });
    let group = socketsByAddress.get(address);
    if (!group) {
      group = new Set<WebSocket>();
      socketsByAddress.set(address, group);
    }
    group.add(ws);
    sendWsJson(ws, {
      type: 'auth:ok',
      address,
      onlineAddresses: getOnlineAddresses(),
    });
    broadcastPresence();
  };

  const detachSocketIdentity = (ws: WebSocket): void => {
    const meta = socketIdentity.get(ws);
    if (!meta) return;
    socketIdentity.delete(ws);
    const group = socketsByAddress.get(meta.address);
    if (group) {
      group.delete(ws);
      if (group.size === 0) {
        socketsByAddress.delete(meta.address);
      }
    }
    broadcastPresence();
  };

  httpServer.on('upgrade', (req, socket, head) => {
    let pathname = '';
    try {
      pathname = new URL(req.url || '/', 'http://localhost').pathname;
    } catch {
      socket.destroy();
      return;
    }
    if (pathname !== '/ws/wipstr-mail') {
      return;
    }

    const originHeader = req.headers.origin;
    const hostHeader = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
    if (originHeader && hostHeader) {
      try {
        if (new URL(originHeader).host !== hostHeader) {
          socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
          socket.destroy();
          return;
        }
      } catch {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
    }

    mailWss.handleUpgrade(req, socket, head, (ws) => {
      const cookies = parseCookies(req.headers.cookie);
      const cookieSession = verifySessionToken(cookies.wipstr_session);
      if (cookieSession) {
        const acc = mailStore.getAccountById(cookieSession.accountId);
        if (acc) {
          attachSocketIdentity(ws, acc.id, acc.address);
        }
      }

      ws.on('message', async (raw) => {
        let msg: Record<string, unknown> | null = null;
        try {
          msg = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
        } catch {
          return;
        }
        if (!msg || typeof msg.type !== 'string') return;

        if (msg.type === 'auth' && typeof msg.token === 'string') {
          const verified = verifySessionToken(msg.token);
          if (!verified) {
            sendWsJson(ws, { type: 'auth:error', error: 'Geçersiz oturum.' });
            return;
          }
          const acc = mailStore.getAccountById(verified.accountId);
          if (acc) {
            attachSocketIdentity(ws, acc.id, acc.address);
          }
          return;
        }

        const identity = socketIdentity.get(ws);
        if (!identity) {
          sendWsJson(ws, { type: 'auth:error', error: 'Oturum doğrulanmadı.' });
          return;
        }

        if (msg.type === 'typing' && typeof msg.toAddress === 'string') {
          const target = msg.toAddress.trim().toLowerCase();
          if (target) {
            pushToAddress(target, {
              type: 'typing:update',
              fromAddress: identity.address,
              isTyping: Boolean(msg.isTyping),
            });
          }
          return;
        }

        if (msg.type === 'chat:send') {
          try {
            const delivered = await mailStore.sendMessage(identity.accountId, {
              toAddress: String(msg.toAddress ?? ''),
              subject: String(msg.subject ?? 'Wipstr Sohbet'),
              body: String(msg.body ?? ''),
            });
            pushToAddress(identity.address, {
              type: 'mail:sent',
              message: delivered.sentCopy,
            });
            if (delivered.inboxCopy) {
              pushToAddress(delivered.recipientAddress, {
                type: 'mail:received',
                message: delivered.inboxCopy,
              });
            }
            if (delivered.autoReply) {
              pushToAddress(identity.address, {
                type: 'mail:received',
                message: delivered.autoReply,
              });
            }
          } catch (err) {
            sendWsJson(ws, {
              type: 'mail:error',
              error: err instanceof Error ? err.message : 'Mesaj gönderilemedi.',
            });
          }
        }
      });

      ws.on('close', () => {
        detachSocketIdentity(ws);
      });
      ws.on('error', () => {
        detachSocketIdentity(ws);
      });
    });
  });

  app.get('/api/health', (_req, res) => {
    const stats = searchIndex.getStats();
    res.json({
      ok: true,
      engine: 'Wipstr',
      cacheEntries: memoryCache.size,
      indexedDocs: stats.totalDocs,
      indexedTerms: stats.totalUniqueTerms,
    });
  });

  app.get('/api/cache', (_req, res) => {
    const items = Array.from(memoryCache.entries()).map(([url, entry]) => ({
      url,
      byteLength: entry.network.byteLength,
      statusCode: entry.network.statusCode,
      ageSeconds: Math.round((Date.now() - entry.storedAt) / 1000),
    }));
    res.json({ count: items.length, items });
  });

  app.delete('/api/cache', (_req, res) => {
    memoryCache.clear();
    res.json({ cleared: true });
  });

  app.get('/api/suggest', (req, res) => {
    const prefix = typeof req.query.q === 'string' ? req.query.q : '';
    const lastWord = prefix.trim().split(/\s+/).pop() ?? '';
    res.json({ suggestions: searchIndex.suggest(lastWord, 7) });
  });

  app.get('/api/search', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const domainFilter = typeof req.query.domain === 'string' ? req.query.domain.trim() : '';
    const sourceRaw = typeof req.query.source === 'string' ? req.query.source : 'all';
    const sourceFilter =
      sourceRaw === 'yerel' || sourceRaw === 'canli-web' ? sourceRaw : 'all';
    const limitRaw = Number.parseInt(String(req.query.limit ?? '30'), 10);
    const limit = Number.isNaN(limitRaw) ? 30 : Math.min(Math.max(limitRaw, 1), 100);
    const allowLiveDiscovery = req.query.live !== '0' && sourceFilter !== 'yerel';
    const forceLiveDiscovery = req.query.live === '1' && sourceFilter !== 'yerel';

    let payload = searchIndex.search(q, { domainFilter, sourceFilter, limit });
    let liveDiscovered = 0;

    if (
      allowLiveDiscovery &&
      q.trim().length >= 2 &&
      (forceLiveDiscovery || payload.results.length < 8)
    ) {
      liveDiscovered = await discoverLiveWebResults(q, forceLiveDiscovery);
      if (liveDiscovered > 0) {
        payload = searchIndex.search(q, { domainFilter, sourceFilter, limit });
      }
    }

    res.json({ ...payload, liveDiscovered });
  });

  app.get('/api/index', (_req, res) => {
    res.json(searchIndex.getStats());
  });

  app.get('/api/index/export', (_req, res) => {
    const stats = searchIndex.getStats();
    res.setHeader('Content-Disposition', 'attachment; filename="wipstr-dizin.json"');
    res.json({
      engine: 'Wipstr',
      exportedAt: new Date().toISOString(),
      totalDocs: stats.totalDocs,
      totalUniqueTerms: stats.totalUniqueTerms,
      documents: stats.documents,
    });
  });

  app.delete('/api/index', (_req, res) => {
    const removed = searchIndex.clearExternal();
    schedulePersistSearchIndex();
    res.json({ cleared: true, removed, stats: searchIndex.getStats() });
  });

  app.post('/api/crawl', async (req, res) => {
    const rawSeeds: unknown = req.body?.seedUrls;
    if (!Array.isArray(rawSeeds) || rawSeeds.length === 0) {
      res.status(400).json({ error: 'Tarama başlatmak için en az bir başlangıç adresi girin.' });
      return;
    }

    const maxPagesRaw = Number.parseInt(String(req.body?.maxPages ?? '12'), 10);
    const maxPages = Number.isNaN(maxPagesRaw) ? 12 : Math.min(Math.max(maxPagesRaw, 1), 60);
    const maxDepthRaw = Number.parseInt(String(req.body?.maxDepth ?? '1'), 10);
    const maxDepth = Number.isNaN(maxDepthRaw) ? 1 : Math.min(Math.max(maxDepthRaw, 0), 2);
    const sameDomainOnly = Boolean(req.body?.sameDomainOnly);

    const crawlStart = performance.now();
    const visited = new Set<string>();
    const queue: { url: string; depth: number; seedHost: string }[] = [];

    for (const raw of rawSeeds.slice(0, 60)) {
      if (typeof raw !== 'string' || !raw.trim()) continue;
      let normalized = raw.trim();
      if (!/^https?:\/\//i.test(normalized)) normalized = `https://${normalized}`;
      try {
        const parsed = new URL(normalized);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          const clean = parsed.toString();
          if (!visited.has(clean)) {
            visited.add(clean);
            queue.push({ url: clean, depth: 0, seedHost: parsed.hostname.replace(/^www\./, '') });
          }
        }
      } catch {
        // Skip invalid seed
      }
    }

    if (queue.length === 0) {
      res.status(400).json({ error: 'Geçerli bir HTTP veya HTTPS başlangıç adresi bulunamadı.' });
      return;
    }

    const crawledPages: {
      url: string;
      finalUrl: string;
      title: string;
      ok: boolean;
      error?: string;
      depth: number;
      wordCount: number;
      discoveredLinks: number;
      crawlMs: number;
    }[] = [];

    const newDocs: IndexedDocument[] = [];
    let processedCount = 0;

    while (queue.length > 0 && processedCount < maxPages) {
      const remainingSlots = maxPages - processedCount;
      const batch = queue.splice(0, Math.min(4, remainingSlots));
      processedCount += batch.length;

      const settled = await Promise.allSettled(
        batch.map(async (item) => {
          const itemStart = performance.now();
          const { rawHtml, externalCssList, network } = await fetchDocumentForEngine(item.url, false);
          const result = executeParsEngine({
            url: network.finalUrl,
            rawHtml,
            externalCssList,
            network,
          });
          const crawlMs = Number((performance.now() - itemStart).toFixed(2));
          const doc = buildIndexedDocumentFromEngine(result, crawlMs);
          return { item, doc, result, crawlMs };
        })
      );

      for (let i = 0; i < settled.length; i++) {
        const outcome = settled[i];
        const task = batch[i];
        if (outcome.status === 'fulfilled') {
          const { doc, result, crawlMs } = outcome.value;
          newDocs.push(doc);

          let discovered = 0;
          if (task.depth < maxDepth) {
            for (const link of result.analysis.links) {
              if (link.kind !== 'internal' && link.kind !== 'external') continue;
              if (!link.resolvedUrl.startsWith('http://') && !link.resolvedUrl.startsWith('https://')) {
                continue;
              }
              try {
                const u = new URL(link.resolvedUrl);
                u.hash = '';
                for (const p of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid']) {
                  u.searchParams.delete(p);
                }
                const cleanUrl = u.toString();
                if (/\.(pdf|zip|png|jpe?g|gif|webp|svg|mp4|mp3|exe)$/i.test(u.pathname)) {
                  continue;
                }
                const targetHost = u.hostname.replace(/^www\./, '');
                if (sameDomainOnly && targetHost !== task.seedHost) {
                  continue;
                }
                if (!visited.has(cleanUrl) && queue.length < maxPages * 3) {
                  visited.add(cleanUrl);
                  queue.push({ url: cleanUrl, depth: task.depth + 1, seedHost: task.seedHost });
                  discovered++;
                }
              } catch {
                // ignore malformed link
              }
            }
          }

          crawledPages.push({
            url: task.url,
            finalUrl: doc.url,
            title: doc.title,
            ok: true,
            depth: task.depth,
            wordCount: doc.wordCount,
            discoveredLinks: discovered,
            crawlMs,
          });
        } else {
          crawledPages.push({
            url: task.url,
            finalUrl: task.url,
            title: 'Erişilemedi',
            ok: false,
            error:
              outcome.reason instanceof Error ? outcome.reason.message : 'Bağlantı hatası',
            depth: task.depth,
            wordCount: 0,
            discoveredLinks: 0,
            crawlMs: 0,
          });
        }
      }
    }

    if (newDocs.length > 0) {
      searchIndex.upsertMany(newDocs);
      schedulePersistSearchIndex();
    }

    const totalCrawlMs = Number((performance.now() - crawlStart).toFixed(2));
    res.json({
      crawledCount: crawledPages.filter((p) => p.ok).length,
      failedCount: crawledPages.filter((p) => !p.ok).length,
      totalCrawlMs,
      pages: crawledPages,
      indexStats: searchIndex.getStats(),
    });
  });

  app.post('/api/fetch', async (req, res) => {
    const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const bypassCache = Boolean(req.body?.bypassCache);
    const method = req.body?.method === 'POST' ? 'POST' : 'GET';
    const rawFormBody = req.body?.formBody;
    let formBody: Record<string, string> | undefined;
    if (method === 'POST' && rawFormBody && typeof rawFormBody === 'object' && !Array.isArray(rawFormBody)) {
      formBody = {};
      for (const [k, v] of Object.entries(rawFormBody as Record<string, unknown>).slice(0, 40)) {
        if (typeof v === 'string') {
          formBody[k] = v;
        }
      }
    }

    if (!url) {
      res.status(400).json({ error: 'Lütfen geçerli bir URL girin.' });
      return;
    }

    try {
      const payload = await fetchDocumentForEngine(url, bypassCache, { method, formBody });
      if (method === 'GET') {
        indexFetchedHtml(payload.network.finalUrl, payload.rawHtml, payload.externalCssList, payload.network);
      }
      res.json(payload);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Sayfa çekilirken beklenmeyen bir hata oluştu.';
      res.status(400).json({ error: message });
    }
  });

  app.get('/api/media', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl || (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://'))) {
      res.status(400).send('Geçersiz medya adresi.');
      return;
    }

    try {
      const mediaRes = await safeFetchWithRedirects(
        rawUrl,
        'image/avif,image/webp,image/png,image/jpeg,image/gif,*/*;q=0.5',
        MAX_MEDIA_BYTES,
        { binary: true }
      );
      if (mediaRes.statusCode < 200 || mediaRes.statusCode >= 400 || !mediaRes.buffer) {
        res.status(404).send('Görsel alınamadı.');
        return;
      }

      const rawMime = (mediaRes.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (!rawMime.startsWith('image/') || rawMime === 'image/svg+xml' || rawMime === 'image/svg') {
        res.status(415).send('Desteklenmeyen veya güvenli olmayan görsel türü.');
        return;
      }

      res.setHeader('Content-Type', rawMime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.send(mediaRes.buffer);
    } catch {
      res.status(400).send('Medya getirilemedi.');
    }
  });

  app.options('/api/live-resource', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Accept, X-Requested-With, Range'
    );
    res.setHeader('Access-Control-Max-Age', '3600');
    res.status(204).end();
  });

  app.all(
    '/api/live-resource',
    express.raw({ type: '*/*', limit: '1mb' }),
    async (req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Type, X-Wipstr-Final-Url');
      res.setHeader('Content-Security-Policy', 'sandbox');
      res.setHeader('X-Content-Type-Options', 'nosniff');

      const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
      if (!rawUrl || (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://'))) {
        res.status(400).send('Geçersiz kaynak adresi.');
        return;
      }

      const methodUpper = req.method.toUpperCase();
      const allowedMethods: FetchHttpMethod[] = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'];
      if (!allowedMethods.includes(methodUpper as FetchHttpMethod)) {
        res.status(405).send('Desteklenmeyen HTTP metodu.');
        return;
      }
      const method = methodUpper as FetchHttpMethod;

      let safeReferer: string | undefined;
      let safeOrigin: string | undefined;
      const rawRef = typeof req.query.ref === 'string' ? req.query.ref.trim() : '';
      if (rawRef) {
        try {
          const parsedRef = new URL(rawRef);
          if (parsedRef.protocol === 'http:' || parsedRef.protocol === 'https:') {
            safeReferer = parsedRef.toString();
            safeOrigin = parsedRef.origin;
          }
        } catch {
          // ignore invalid referer query
        }
      }

      const reqContentType =
        typeof req.headers['content-type'] === 'string' ? req.headers['content-type'] : undefined;
      const rawBody =
        method !== 'GET' && method !== 'HEAD' && Buffer.isBuffer(req.body) && req.body.length > 0
          ? req.body
          : undefined;

      try {
        const fetched = await safeFetchWithRedirects(rawUrl, '*/*', MAX_RESOURCE_BYTES, {
          binary: true,
          method,
          encodedBody: rawBody,
          contentType: reqContentType,
          referer: safeReferer,
          origin: safeOrigin,
        });

        const upstreamCt = fetched.headers['content-type'] || 'application/octet-stream';
        const lowerMime = upstreamCt.split(';')[0].trim().toLowerCase();
        res.setHeader('X-Wipstr-Final-Url', fetched.finalUrl);

        if (lowerMime.includes('text/html') && req.query.mod !== '1') {
          res.setHeader('Content-Type', upstreamCt);
        } else {
          res.setHeader('Content-Type', upstreamCt);
        }

        const isModuleRewrite =
          req.query.mod === '1' &&
          (lowerMime.includes('javascript') || lowerMime.includes('ecmascript'));
        const isCss = lowerMime === 'text/css';
        const hostHeader = req.get('x-forwarded-host') || req.get('host') || 'localhost:3000';
        const protoHeader = req.secure || req.get('x-forwarded-proto') === 'https' ? 'https' : 'http';
        const proxyOrigin = `${protoHeader}://${hostHeader}`;

        if (isModuleRewrite && fetched.buffer) {
          let jsText = fetched.buffer.toString('utf8');
          const baseRef = encodeURIComponent(safeReferer || fetched.finalUrl);
          const rewriteModSpec = (spec: string): string => {
            if (!spec || (!spec.startsWith('./') && !spec.startsWith('../') && !spec.startsWith('/'))) {
              return spec;
            }
            try {
              const abs = new URL(spec, fetched.finalUrl).toString();
              return `${proxyOrigin}/api/live-resource?url=${encodeURIComponent(abs)}&ref=${baseRef}&mod=1`;
            } catch {
              return spec;
            }
          };
          jsText = jsText
            .replace(/(\bfrom\s*)(['"])([^'"]+)\2/g, (_m, p1, q, spec) => `${p1}${q}${rewriteModSpec(spec)}${q}`)
            .replace(/(\bimport\s*\(\s*)(['"])([^'"]+)\2(\s*\))/g, (_m, p1, q, spec, p4) => `${p1}${q}${rewriteModSpec(spec)}${q}${p4}`);
          res.status(fetched.statusCode).send(jsText);
          return;
        }

        if (isCss && fetched.buffer) {
          let cssText = decodeBufferWithCharset(fetched.buffer, upstreamCt);
          const baseRef = encodeURIComponent(safeReferer || fetched.finalUrl);
          cssText = cssText.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (full, quote, rawTarget) => {
            const cleanTarget = String(rawTarget).trim();
            if (
              !cleanTarget ||
              cleanTarget.startsWith('data:') ||
              cleanTarget.startsWith('blob:') ||
              cleanTarget.startsWith('#')
            ) {
              return full;
            }
            try {
              const abs = new URL(cleanTarget, fetched.finalUrl).toString();
              if (abs.startsWith('http://') || abs.startsWith('https://')) {
                return `url(${quote}${proxyOrigin}/api/live-resource?url=${encodeURIComponent(abs)}&ref=${baseRef}${quote})`;
              }
            } catch {
              // keep original url()
            }
            return full;
          });
          res.setHeader('Content-Type', 'text/css; charset=utf-8');
          res.status(fetched.statusCode).send(cssText);
          return;
        }

        res.status(fetched.statusCode).send(fetched.buffer ?? Buffer.alloc(0));
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Kaynak getirilemedi.';
        res.status(400).send(msg);
      }
    }
  );

  app.get('/api/live-proxy', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const bypassCache = req.query.bypass === '1';
    if (!rawUrl || (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://'))) {
      res.status(400).send('Geçersiz hedef URL.');
      return;
    }

    try {
      const { rawHtml, network } = await fetchDocumentForEngine(rawUrl, bypassCache);
      const ct = (network.contentType || 'text/html').toLowerCase();
      if (!/html|xhtml/i.test(ct) && ct.includes('/')) {
        res.status(415).send('Yalnızca HTML sayfalar etkileşimli önizlenebilir.');
        return;
      }

      const hostHeader = req.get('x-forwarded-host') || req.get('host') || 'localhost:3000';
      const protoHeader = req.secure || req.get('x-forwarded-proto') === 'https' ? 'https' : 'http';
      const serverOrigin = `${protoHeader}://${hostHeader}`;

      const escapedFinalUrl = network.finalUrl
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

      let html = rawHtml
        .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?content-security-policy["']?[^>]*>/gi, '')
        .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?x-frame-options["']?[^>]*>/gi, '')
        .replace(/(<(?:script|link)\b[^>]*?)\s+integrity\s*=\s*["'][^"']*["']/gi, '$1')
        .replace(/(<(?:script|link)\b[^>]*?)\s+crossorigin(?:\s*=\s*["'][^"']*["'])?/gi, '$1');

      const encodedPageRef = encodeURIComponent(network.finalUrl);
      html = html.replace(
        /<script\b([^>]*\btype\s*=\s*["']module["'][^>]*)\bsrc\s*=\s*["']([^"']+)["']([^>]*)>/gi,
        (full, pre, srcVal, post) => {
          if (srcVal.startsWith('data:') || srcVal.startsWith('blob:')) return full;
          try {
            const abs = new URL(srcVal, network.finalUrl).toString();
            if (!abs.startsWith('http://') && !abs.startsWith('https://')) return full;
            const proxied = `${serverOrigin}/api/live-resource?url=${encodeURIComponent(abs)}&ref=${encodedPageRef}&mod=1`;
            return `<script${pre}src="${proxied.replace(/"/g, '&quot;')}"${post}>`;
          } catch {
            return full;
          }
        }
      );

      html = html.replace(
        /<link\b([^>]*\brel\s*=\s*["'][^"']*modulepreload[^"']*["'][^>]*)\bhref\s*=\s*["']([^"']+)["']([^>]*)>/gi,
        (full, pre, hrefVal, post) => {
          try {
            const abs = new URL(hrefVal, network.finalUrl).toString();
            if (!abs.startsWith('http://') && !abs.startsWith('https://')) return full;
            const proxied = `${serverOrigin}/api/live-resource?url=${encodeURIComponent(abs)}&ref=${encodedPageRef}&mod=1`;
            return `<link${pre}href="${proxied.replace(/"/g, '&quot;')}"${post}>`;
          } catch {
            return full;
          }
        }
      );

      const bridgeConfigJson = JSON.stringify({
        baseUrl: network.finalUrl,
        serverOrigin,
      }).replace(/</g, '\\u003c');

      const bridgeScript = `<script>(function(){try{var CFG=${bridgeConfigJson};var BASE_URL=CFG.baseUrl;var WIPSTR_ORIGIN=(function(){try{var m=String(window.location.href).match(/^https?:\\/\\/[^/?#]+/i);return m?m[0]:CFG.serverOrigin;}catch(e){return CFG.serverOrigin;}})();var RES_PREFIX=WIPSTR_ORIGIN+'/api/live-resource';var mkStore=function(){var s={};return{getItem:function(k){return Object.prototype.hasOwnProperty.call(s,k)?s[k]:null},setItem:function(k,v){s[k]=String(v)},removeItem:function(k){delete s[k]},clear:function(){s={}},key:function(i){return Object.keys(s)[i]||null},get length(){return Object.keys(s).length}};};try{void window.localStorage}catch(e){Object.defineProperty(window,'localStorage',{value:mkStore()})}try{void window.sessionStorage}catch(e){Object.defineProperty(window,'sessionStorage',{value:mkStore()})}try{void document.cookie}catch(e){var _jar={};Object.defineProperty(document,'cookie',{configurable:true,get:function(){return Object.keys(_jar).map(function(k){return k+'='+_jar[k]}).join('; ')},set:function(v){var p=String(v||'').split(';')[0];var eq=p.indexOf('=');if(eq>0){_jar[p.slice(0,eq).trim()]=p.slice(eq+1).trim();}}});}var absResolve=function(u){try{return new URL(String(u),BASE_URL).toString()}catch(e){return String(u||'')}};var toProxyRes=function(rawUrl){var abs=absResolve(rawUrl);if(!abs||abs.indexOf(RES_PREFIX)===0||!/^https?:\\/\\//i.test(abs))return rawUrl;return RES_PREFIX+'?url='+encodeURIComponent(abs)+'&ref='+encodeURIComponent(BASE_URL);};var postParent=function(msg){try{if(window.parent&&window.parent!==window){window.parent.postMessage(msg,'*');return true;}}catch(err){}return false;};var nav=function(u,method,formBody){var abs=absResolve(u);if(!/^https?:\\/\\//i.test(abs))return false;return postParent({type:'wipstr-proxy-navigate',url:abs,method:method||'GET',formBody:formBody||undefined});};try{var origPush=history.pushState.bind(history);var origReplace=history.replaceState.bind(history);history.pushState=function(st,title,u){if(u){var next=absResolve(u);BASE_URL=next;postParent({type:'wipstr-proxy-url',url:next});}try{return origPush(st,title,u);}catch(e){}};history.replaceState=function(st,title,u){if(u){var next=absResolve(u);BASE_URL=next;postParent({type:'wipstr-proxy-url',url:next});}try{return origReplace(st,title,u);}catch(e){}};}catch(e){}var origFetch=window.fetch;if(origFetch){window.fetch=function(input,init){try{var raw=typeof input==='string'?input:(input&&typeof input==='object'&&'url'in input?input.url:String(input));if(!raw||/^(?:data:|blob:|about:)/i.test(raw)||raw.indexOf(RES_PREFIX)===0){return origFetch.call(window,input,init);}var proxied=toProxyRes(raw);var nextInit=Object.assign({},init||{});nextInit.credentials='omit';if(typeof input==='object'&&input){if(!nextInit.method&&input.method)nextInit.method=input.method;if(!nextInit.headers&&input.headers)nextInit.headers=input.headers;}return origFetch.call(window,proxied,nextInit);}catch(err){return origFetch.call(window,input,init);}};}if(window.XMLHttpRequest){var origOpen=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(method,url,async,user,pass){try{if(url&&!/^(?:data:|blob:|about:)/i.test(String(url))&&String(url).indexOf(RES_PREFIX)!==0){url=toProxyRes(String(url));}}catch(e){}return origOpen.call(this,method,url,async!==false,user,pass);};try{Object.defineProperty(XMLHttpRequest.prototype,'withCredentials',{configurable:true,get:function(){return false;},set:function(){}});}catch(e){}}window.addEventListener('error',function(ev){var el=ev&&ev.target;if(!el||el.nodeType!==1||el.getAttribute('data-wipstr-retried'))return;var tag=el.tagName;if(tag==='IMG'&&el.getAttribute('src')){el.setAttribute('data-wipstr-retried','1');el.src=toProxyRes(el.getAttribute('src'));}else if(tag==='LINK'&&el.getAttribute('href')&&/stylesheet/i.test(el.getAttribute('rel')||'')){el.setAttribute('data-wipstr-retried','1');el.href=toProxyRes(el.getAttribute('href'));}else if(tag==='SCRIPT'&&el.getAttribute('src')){el.setAttribute('data-wipstr-retried','1');var ns=document.createElement('script');ns.setAttribute('data-wipstr-retried','1');if(el.type)ns.type=el.type;ns.src=toProxyRes(el.getAttribute('src'));if(el.parentNode)el.parentNode.insertBefore(ns,el.nextSibling);}},true);document.addEventListener('click',function(ev){if(ev.defaultPrevented||ev.button!==0||ev.metaKey||ev.ctrlKey||ev.shiftKey||ev.altKey)return;var el=ev.target;while(el&&el.tagName!=='A')el=el.parentElement;if(!el)return;var rawHref=el.getAttribute('href')||'';if(!rawHref||rawHref.charAt(0)==='#'||/^javascript:/i.test(rawHref))return;if(nav(rawHref,'GET')){ev.preventDefault();}},false);document.addEventListener('submit',function(ev){if(ev.defaultPrevented)return;var form=ev.target;if(!form||form.tagName!=='FORM')return;var rawAction=form.getAttribute('action')||BASE_URL;var method=(form.getAttribute('method')||'GET').toUpperCase()==='POST'?'POST':'GET';var absAction=absResolve(rawAction);if(!/^https?:\\/\\//i.test(absAction))return;try{var fd=new FormData(form);if(method==='GET'){var u=new URL(absAction);u.search='';fd.forEach(function(v,k){if(typeof v==='string')u.searchParams.append(k,v);});if(nav(u.toString(),'GET')){ev.preventDefault();}}else{var bodyObj={};fd.forEach(function(v,k){if(typeof v==='string')bodyObj[k]=v;});if(nav(absAction,'POST',bodyObj)){ev.preventDefault();}}}catch(e){}},false);window.open=function(u){if(u)nav(u,'GET');return null;};}catch(e){}})();</script>`;
      const headInject = `<base href="${escapedFinalUrl}">${bridgeScript}`;

      if (/<head\b[^>]*>/i.test(html)) {
        html = html
          .replace(/<base\b[^>]*>/gi, '')
          .replace(/<head\b[^>]*>/i, (match) => `${match}${headInject}`);
      } else {
        html = `${headInject}${html}`;
      }

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader(
        'Content-Security-Policy',
        "sandbox allow-scripts allow-forms allow-popups allow-modals; frame-ancestors 'self'"
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.status(network.statusCode >= 200 && network.statusCode < 600 ? network.statusCode : 200).send(html);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sayfa yüklenemedi.';
      res.status(400).setHeader('Content-Type', 'text/plain; charset=utf-8').send(msg);
    }
  });

  // ── Wipstr E-posta & Hesap Sistemi API ─────────────────────────────────────
  const requireMailSession = (
    req: express.Request,
    res: express.Response
  ): { accountId: string; address: string } | null => {
    const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase());
    const session = extractVerifiedSession(req);
    if (!session) {
      res.status(401).json({ error: 'Wipstr E-posta oturumu gereklidir.' });
      return null;
    }
    if (isMutation && session.viaCookie && !isSameOriginMutationAllowed(req)) {
      res.status(403).json({ error: 'Güvenlik doğrulaması başarısız.' });
      return null;
    }
    return { accountId: session.accountId, address: session.address };
  };

  app.get('/api/wipstr-mail/session', (req, res) => {
    const session = extractVerifiedSession(req);
    if (!session) {
      res.json({ account: null });
      return;
    }
    const account = mailStore.getAccountById(session.accountId);
    if (!account) {
      setWipstrSessionCookie(req, res, null);
      res.json({ account: null });
      return;
    }
    const mail = mailStore.getMessagesForAccount(account.id);
    const directory = mailStore.listDirectory(account.address);
    res.json({ account, mail, directory, onlineAddresses: getOnlineAddresses() });
  });

  app.post('/api/wipstr-mail/register', async (req, res) => {
    try {
      const { account, token } = await mailStore.registerAccount({
        username: String(req.body?.username ?? ''),
        displayName: String(req.body?.displayName ?? ''),
        password: String(req.body?.password ?? ''),
        theme: req.body?.theme === 'dark' ? 'dark' : 'light',
        defaultViewport:
          req.body?.defaultViewport === '390' || req.body?.defaultViewport === '768'
            ? req.body.defaultViewport
            : '1280',
      });
      setWipstrSessionCookie(req, res, token);
      broadcastAllSockets(
        {
          type: 'directory:peer',
          peer: { address: account.address, displayName: account.displayName },
        },
        account.address
      );
      const mail = mailStore.getMessagesForAccount(account.id);
      const directory = mailStore.listDirectory(account.address);
      res.status(201).json({ token, account, mail, directory, onlineAddresses: getOnlineAddresses() });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Wipstr E-posta hesabı oluşturulamadı.';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/wipstr-mail/login', (req, res) => {
    try {
      const { account, token } = mailStore.loginAccount({
        identifier: String(req.body?.identifier ?? ''),
        password: String(req.body?.password ?? ''),
      });
      setWipstrSessionCookie(req, res, token);
      const mail = mailStore.getMessagesForAccount(account.id);
      const directory = mailStore.listDirectory(account.address);
      res.json({ token, account, mail, directory, onlineAddresses: getOnlineAddresses() });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Giriş yapılamadı.';
      res.status(401).json({ error: msg });
    }
  });

  app.post('/api/wipstr-mail/logout', (req, res) => {
    setWipstrSessionCookie(req, res, null);
    res.json({ ok: true });
  });

  app.get('/api/wipstr-mail/messages', (req, res) => {
    const authUser = requireMailSession(req, res);
    if (!authUser) return;
    try {
      const mail = mailStore.getMessagesForAccount(authUser.accountId);
      const directory = mailStore.listDirectory(authUser.address);
      res.json({ ...mail, directory, onlineAddresses: getOnlineAddresses() });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Bulunamadı.' });
    }
  });

  app.post('/api/wipstr-mail/send', async (req, res) => {
    const authUser = requireMailSession(req, res);
    if (!authUser) return;
    try {
      const delivered = await mailStore.sendMessage(authUser.accountId, {
        toAddress: String(req.body?.toAddress ?? ''),
        subject: String(req.body?.subject ?? ''),
        body: String(req.body?.body ?? ''),
      });
      pushToAddress(authUser.address, {
        type: 'mail:sent',
        message: delivered.sentCopy,
      });
      if (delivered.inboxCopy) {
        pushToAddress(delivered.recipientAddress, {
          type: 'mail:received',
          message: delivered.inboxCopy,
        });
      }
      if (delivered.autoReply) {
        pushToAddress(authUser.address, {
          type: 'mail:received',
          message: delivered.autoReply,
        });
      }
      const mail = mailStore.getMessagesForAccount(authUser.accountId);
      res.status(201).json({ message: delivered.sentCopy, ...mail });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'E-posta gönderilemedi.' });
    }
  });

  app.post('/api/wipstr-mail/conversations/read', async (req, res) => {
    const authUser = requireMailSession(req, res);
    if (!authUser) return;
    try {
      await mailStore.markConversationRead(
        authUser.accountId,
        String(req.body?.peerAddress ?? '')
      );
      const mail = mailStore.getMessagesForAccount(authUser.accountId);
      res.json(mail);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'İşlem başarısız.' });
    }
  });

  app.patch('/api/wipstr-mail/messages/:id', async (req, res) => {
    const authUser = requireMailSession(req, res);
    if (!authUser) return;
    try {
      await mailStore.updateMessageState(authUser.accountId, req.params.id, {
        read: typeof req.body?.read === 'boolean' ? req.body.read : undefined,
        starred: typeof req.body?.starred === 'boolean' ? req.body.starred : undefined,
      });
      const mail = mailStore.getMessagesForAccount(authUser.accountId);
      res.json(mail);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Mesaj güncellenemedi.' });
    }
  });

  app.delete('/api/wipstr-mail/messages/:id', async (req, res) => {
    const authUser = requireMailSession(req, res);
    if (!authUser) return;
    try {
      await mailStore.deleteMessage(authUser.accountId, req.params.id);
      const mail = mailStore.getMessagesForAccount(authUser.accountId);
      res.json(mail);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Mesaj silinemedi.' });
    }
  });

  app.patch('/api/wipstr-mail/preferences', async (req, res) => {
    const authUser = requireMailSession(req, res);
    if (!authUser) return;
    try {
      const account = await mailStore.updatePreferences(authUser.accountId, {
        theme: req.body?.theme === 'dark' ? 'dark' : req.body?.theme === 'light' ? 'light' : undefined,
        defaultViewport:
          req.body?.defaultViewport === '390' ||
          req.body?.defaultViewport === '768' ||
          req.body?.defaultViewport === '1280'
            ? req.body.defaultViewport
            : undefined,
      });
      res.json({ account });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Tercihler kaydedilemedi.' });
    }
  });

  app.post('/api/wipstr-mail/bookmarks', async (req, res) => {
    const authUser = requireMailSession(req, res);
    if (!authUser) return;
    try {
      const action = req.body?.action === 'remove' ? 'remove' : 'save';
      const bookmarks = await mailStore.toggleBookmark(
        authUser.accountId,
        action,
        String(req.body?.url ?? ''),
        typeof req.body?.title === 'string' ? req.body.title : undefined
      );
      res.json({ bookmarks });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Yer imi güncellenemedi.' });
    }
  });

  app.post('/api/wipstr-mail/history', async (req, res) => {
    const authUser = requireMailSession(req, res);
    if (!authUser) return;
    try {
      const history = await mailStore.recordHistory(
        authUser.accountId,
        String(req.body?.url ?? ''),
        typeof req.body?.title === 'string' ? req.body.title : undefined
      );
      res.json({ history });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Geçmiş kaydedilemedi.' });
    }
  });

  app.delete('/api/wipstr-mail/history/:id', async (req, res) => {
    const authUser = requireMailSession(req, res);
    if (!authUser) return;
    try {
      const history = await mailStore.deleteHistoryItem(authUser.accountId, req.params.id);
      res.json({ history });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Kayıt silinemedi.' });
    }
  });

  app.delete('/api/wipstr-mail/history', async (req, res) => {
    const authUser = requireMailSession(req, res);
    if (!authUser) return;
    try {
      const history = await mailStore.clearHistory(authUser.accountId);
      res.json({ history });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Geçmiş temizlenemedi.' });
    }
  });

  app.post('/api/batch-analyze', async (req, res) => {
    const rawUrls: unknown = req.body?.urls;
    if (!Array.isArray(rawUrls) || rawUrls.length === 0) {
      res.status(400).json({ error: 'Analiz için en az bir URL gereklidir.' });
      return;
    }

    const urls = rawUrls
      .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
      .slice(0, 8);

    const settled = await Promise.allSettled(
      urls.map(async (targetUrl): Promise<BatchUrlSummary> => {
        try {
          const { rawHtml, externalCssList, network } = await fetchDocumentForEngine(targetUrl, false);
          const result = executeParsEngine({
            url: network.finalUrl,
            rawHtml,
            externalCssList,
            network,
          });
          if (network.statusCode >= 200 && network.statusCode < 400) {
            searchIndex.upsertDocument(
              buildIndexedDocumentFromEngine(
                result,
                Number((network.totalNetworkMs + result.timings.totalEngineMs).toFixed(2))
              )
            );
            schedulePersistSearchIndex();
          }
          return {
            url: targetUrl,
            finalUrl: network.finalUrl,
            ok: true,
            statusCode: network.statusCode,
            title: result.analysis.title,
            networkMs: network.totalNetworkMs,
            engineMs: result.timings.totalEngineMs,
            byteLength: network.byteLength,
            domNodeCount: result.analysis.domNodeCount,
            wordCount: result.analysis.wordCount,
            trackerCount: result.analysis.blockedTrackers.length,
            cacheStatus: network.cacheStatus,
          };
        } catch (err) {
          return {
            url: targetUrl,
            finalUrl: targetUrl,
            ok: false,
            error: err instanceof Error ? err.message : 'Bağlantı hatası',
            statusCode: 0,
            title: 'Erişilemedi',
            networkMs: 0,
            engineMs: 0,
            byteLength: 0,
            domNodeCount: 0,
            wordCount: 0,
            trackerCount: 0,
            cacheStatus: 'HATA',
          };
        }
      })
    );

    const summaries = settled.map((item, idx) =>
      item.status === 'fulfilled'
        ? item.value
        : {
            url: urls[idx],
            finalUrl: urls[idx],
            ok: false,
            error: 'İstek tamamlanamadı',
            statusCode: 0,
            title: 'Hata',
            networkMs: 0,
            engineMs: 0,
            byteLength: 0,
            domNodeCount: 0,
            wordCount: 0,
            trackerCount: 0,
            cacheStatus: 'HATA',
          }
    );

    res.json({ results: summaries });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Wipstr Tarayıcı ve Arama Motoru sunucusu port ${PORT} üzerinde çalışıyor.`);
    void bootstrapPopularWebsitesInBackground();
  });
}

startServer();
