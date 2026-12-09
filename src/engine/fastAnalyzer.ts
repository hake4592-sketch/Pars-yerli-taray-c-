import { extractUniversalSiteData } from './siteAdapters.ts';
import type {
  DiagnosticItem,
  ExtractedImage,
  ExtractedLink,
  ExtractedResource,
  HeadingItem,
  PageAnalysisReport,
  ParsNode,
} from './types.ts';

const TRACKER_SIGNATURES: { pattern: RegExp; vendor: string }[] = [
  { pattern: /google-analytics\.com|googletagmanager\.com|gtag\/js/i, vendor: 'Google Analytics / GTM' },
  { pattern: /googlesyndication\.com|doubleclick\.net|googleadservices\.com/i, vendor: 'Google Ads / DoubleClick' },
  { pattern: /connect\.facebook\.net|fbevents\.js|facebook\.com\/tr/i, vendor: 'Meta Pixel' },
  { pattern: /mc\.yandex\.ru|metrika/i, vendor: 'Yandex Metrica' },
  { pattern: /static\.hotjar\.com/i, vendor: 'Hotjar' },
  { pattern: /clarity\.ms/i, vendor: 'Microsoft Clarity' },
  { pattern: /criteo\.com|taboola\.com|outbrain\.com/i, vendor: 'Reklam Ağı İzleyici' },
  { pattern: /cdn\.segment\.com|mixpanel\.com|amplitude\.com/i, vendor: 'Telemetri / Segment' },
];

export function resolveSafeUrl(rawUrl: string, baseUrl: string): { resolved: string; safe: boolean } {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { resolved: '', safe: false };
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('data:text/html')
  ) {
    return { resolved: '', safe: false };
  }
  if (trimmed.startsWith('#')) {
    return { resolved: trimmed, safe: true };
  }
  if (trimmed.startsWith('wipstr://') || trimmed.startsWith('pars://')) {
    return { resolved: trimmed, safe: true };
  }
  try {
    const base =
      baseUrl.startsWith('wipstr://') || baseUrl.startsWith('pars://')
        ? 'https://wipstr.yerli/'
        : baseUrl;
    const parsed = new URL(trimmed, base);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return { resolved: parsed.toString(), safe: true };
    }
    return { resolved: '', safe: false };
  } catch {
    return { resolved: '', safe: false };
  }
}

function getInnerText(node: ParsNode): string {
  if (node.nodeType === 'text') return node.textContent;
  if (node.nodeType === 'element' && (node.tagName === 'script' || node.tagName === 'style')) {
    return '';
  }
  let out = '';
  for (const child of node.children) {
    out += getInnerText(child);
  }
  return out;
}

function detectTracker(url: string): { isTracker: boolean; vendor?: string } {
  for (const sig of TRACKER_SIGNATURES) {
    if (sig.pattern.test(url)) {
      return { isTracker: true, vendor: sig.vendor };
    }
  }
  return { isTracker: false };
}

export function analyzeDocument(params: {
  documentNode: ParsNode;
  baseUrl: string;
  baseHref?: string;
  rawHtml: string;
  domNodeCount: number;
  elementCount: number;
  maxDomDepth: number;
  cssRuleCount: number;
  cssVarCount?: number;
  layoutBoxCount: number;
}): { analysis: PageAnalysisReport; analysisMs: number } {
  const start = performance.now();
  const {
    documentNode,
    baseUrl,
    baseHref = '',
    rawHtml,
    domNodeCount,
    elementCount,
    maxDomDepth,
    cssRuleCount,
    cssVarCount = 0,
    layoutBoxCount,
  } = params;
  const effectiveBase = baseHref ? resolveSafeUrl(baseHref, baseUrl).resolved || baseUrl : baseUrl;

  let title = '';
  let description = '';
  let canonical = '';
  let lang = '';
  let charset = 'UTF-8';
  let ogTitle = '';
  let ogDescription = '';
  let ogImage = '';
  let metaRefreshUrl = '';

  const headings: HeadingItem[] = [];
  const links: ExtractedLink[] = [];
  const images: ExtractedImage[] = [];
  const resources: ExtractedResource[] = [];
  const readerParagraphs: string[] = [];
  const visibleTextChunks: string[] = [];
  const noscriptChunks: string[] = [];
  const jsonLdSummaries: { type: string; headline?: string; description?: string; image?: string }[] = [];

  function pushJsonLdEntry(entry: unknown): void {
    if (!entry || typeof entry !== 'object' || jsonLdSummaries.length >= 5) return;
    const obj = entry as Record<string, unknown>;
    if (Array.isArray(obj['@graph'])) {
      for (const item of obj['@graph']) pushJsonLdEntry(item);
      return;
    }
    const rawType = obj['@type'];
    const type = Array.isArray(rawType)
      ? String(rawType[0] ?? 'Belge')
      : typeof rawType === 'string'
      ? rawType
      : 'Belge';
    const headlineRaw = obj.headline ?? obj.name;
    const headline = typeof headlineRaw === 'string' ? headlineRaw.trim() : undefined;
    const descRaw = obj.description;
    const desc = typeof descRaw === 'string' ? descRaw.trim() : undefined;

    let imageUrl: string | undefined;
    const imgField = obj.image ?? obj.thumbnailUrl;
    if (typeof imgField === 'string') {
      const safe = resolveSafeUrl(imgField, effectiveBase);
      if (safe.safe) imageUrl = safe.resolved;
    } else if (Array.isArray(imgField) && typeof imgField[0] === 'string') {
      const safe = resolveSafeUrl(imgField[0], effectiveBase);
      if (safe.safe) imageUrl = safe.resolved;
    } else if (imgField && typeof imgField === 'object' && typeof (imgField as Record<string, unknown>).url === 'string') {
      const safe = resolveSafeUrl(String((imgField as Record<string, unknown>).url), effectiveBase);
      if (safe.safe) imageUrl = safe.resolved;
    }

    if (headline || desc || imageUrl) {
      jsonLdSummaries.push({
        type,
        headline: headline?.slice(0, 180),
        description: desc?.slice(0, 280),
        image: imageUrl,
      });
    }
  }

  let baseHostname = '';
  try {
    baseHostname = new URL(baseUrl).hostname.replace(/^www\./, '');
  } catch {
    baseHostname = '';
  }

  let inlineStyleCount = 0;

  function pickImageSrc(attrs: Record<string, string>): string {
    const raw = (attrs.src || '').trim();
    const isPlaceholder =
      !raw ||
      raw.startsWith('data:image/gif') ||
      raw.startsWith('data:image/svg') ||
      raw.includes('blank.') ||
      raw.includes('placeholder');
    if (!isPlaceholder) return raw;
    const lazy = (
      attrs['data-src'] ||
      attrs['data-lazy-src'] ||
      attrs['data-original'] ||
      attrs['data-lazy'] ||
      ''
    ).trim();
    if (lazy) return lazy;
    const srcsetVal = attrs.srcset || attrs['data-srcset'] || '';
    if (srcsetVal) {
      const first = srcsetVal.split(',')[0]?.trim().split(/\s+/)[0];
      if (first) return first;
    }
    return raw;
  }

  function walk(node: ParsNode, inIgnoredContainer: boolean, inChromeContainer: boolean, inSvg = false): void {
    if (node.nodeType === 'text') {
      if (!inIgnoredContainer) {
        const cleaned = node.textContent.replace(/\s+/g, ' ').trim();
        if (cleaned) visibleTextChunks.push(cleaned);
      }
      return;
    }

    if (node.nodeType !== 'element') {
      for (const c of node.children) walk(c, inIgnoredContainer, inChromeContainer, inSvg);
      return;
    }

    const tag = node.tagName;
    if (node.attrs.style) inlineStyleCount++;

    if (tag === 'html' && node.attrs.lang) {
      lang = node.attrs.lang;
    }
    if (tag === 'title' && !title && !inSvg) {
      title = getInnerText(node).replace(/\s+/g, ' ').trim();
    }
    if (tag === 'meta') {
      const name = (node.attrs.name || '').toLowerCase();
      const prop = (node.attrs.property || '').toLowerCase();
      const httpEquiv = (node.attrs['http-equiv'] || '').toLowerCase();
      const content = node.attrs.content || '';
      if (node.attrs.charset) charset = node.attrs.charset.toUpperCase();
      if (name === 'description' && content) description = content;
      if ((prop === 'og:title' || (!ogTitle && name === 'twitter:title')) && content) ogTitle = content;
      if ((prop === 'og:description' || (!ogDescription && name === 'twitter:description')) && content) {
        ogDescription = content;
      }
      if ((prop === 'og:image' || (!ogImage && name === 'twitter:image')) && content) {
        const safeImg = resolveSafeUrl(content, effectiveBase);
        if (safeImg.safe) ogImage = safeImg.resolved;
      }
      if (httpEquiv === 'refresh' && content && !metaRefreshUrl) {
        const urlMatch = content.match(/url\s*=\s*['"]?([^'";\s]+)/i);
        if (urlMatch?.[1]) {
          const safeRefresh = resolveSafeUrl(urlMatch[1], effectiveBase);
          if (safeRefresh.safe && safeRefresh.resolved.startsWith('http')) {
            metaRefreshUrl = safeRefresh.resolved;
          }
        }
      }
    }
    if (tag === 'noscript') {
      const nText = getInnerText(node).replace(/\s+/g, ' ').trim();
      if (nText) noscriptChunks.push(nText);
    }
    if (tag === 'link') {
      const rel = (node.attrs.rel || '').toLowerCase();
      const href = node.attrs.href || '';
      if (rel === 'canonical' && href) {
        canonical = resolveSafeUrl(href, effectiveBase).resolved;
      }
      if (rel.includes('stylesheet') && href) {
        const res = resolveSafeUrl(href, effectiveBase);
        if (res.safe) {
          resources.push({ kind: 'stylesheet', url: res.resolved, isTracker: false });
        }
      }
    }
    if (tag === 'script') {
      const scriptType = (node.attrs.type || '').toLowerCase();
      const src = node.attrs.src || '';
      if (scriptType.includes('ld+json') && jsonLdSummaries.length < 5) {
        const rawJson = node.children
          .map((c) => (c.nodeType === 'text' ? c.textContent : ''))
          .join('')
          .trim();
        if (rawJson) {
          try {
            const parsed = JSON.parse(rawJson);
            if (Array.isArray(parsed)) {
              for (const item of parsed) pushJsonLdEntry(item);
            } else {
              pushJsonLdEntry(parsed);
            }
          } catch {
            // ignore malformed JSON-LD
          }
        }
      }
      if (src) {
        const res = resolveSafeUrl(src, effectiveBase);
        const tracker = detectTracker(src);
        resources.push({
          kind: 'script',
          url: res.safe ? res.resolved : src,
          isTracker: tracker.isTracker,
          trackerVendor: tracker.vendor,
        });
      }
    }

    if (/^h[1-6]$/.test(tag)) {
      const hText = getInnerText(node).replace(/\s+/g, ' ').trim();
      if (hText) {
        headings.push({
          level: Number.parseInt(tag[1], 10),
          text: hText,
          nodeId: node.id,
        });
      }
    }

    if (tag === 'p' || tag === 'blockquote' || tag === 'li') {
      const pText = getInnerText(node).replace(/\s+/g, ' ').trim();
      if (pText.length >= 28 && !inIgnoredContainer && !inChromeContainer) {
        readerParagraphs.push(pText);
      }
    }

    if (tag === 'a' && node.attrs.href) {
      const href = node.attrs.href;
      const text = getInnerText(node).replace(/\s+/g, ' ').trim() || href;
      const rel = node.attrs.rel || '';
      if (href.startsWith('#')) {
        links.push({ href, resolvedUrl: href, text, kind: 'anchor', rel });
      } else {
        const res = resolveSafeUrl(href, effectiveBase);
        if (!res.safe) {
          links.push({ href, resolvedUrl: '', text, kind: 'blocked', rel });
        } else {
          let kind: 'internal' | 'external' = 'external';
          try {
            const targetHost = new URL(res.resolved).hostname.replace(/^www\./, '');
            if (baseHostname && (targetHost === baseHostname || targetHost.endsWith(`.${baseHostname}`))) {
              kind = 'internal';
            }
          } catch {
            kind = 'internal';
          }
          links.push({ href, resolvedUrl: res.resolved, text, kind, rel });
        }
      }
    }

    const imgCandidate = tag === 'img' ? pickImageSrc(node.attrs) : '';
    if (tag === 'img' && imgCandidate) {
      const res = resolveSafeUrl(imgCandidate, effectiveBase);
      const alt = (node.attrs.alt || '').trim();
      if (res.safe) {
        images.push({
          src: imgCandidate,
          resolvedUrl: res.resolved,
          alt,
          hasAlt: alt.length > 0,
        });
      }
    }

    const skipChildText =
      inIgnoredContainer || tag === 'script' || tag === 'style' || tag === 'noscript' || tag === 'head' || tag === 'svg';
    const nextChrome =
      inChromeContainer || tag === 'nav' || tag === 'footer' || tag === 'aside';
    const nextSvg = inSvg || tag === 'svg';
    for (const child of node.children) {
      walk(child, skipChildText, nextChrome, nextSvg);
    }
  }

  walk(documentNode, false, false, false);
  const universalData = extractUniversalSiteData(rawHtml, effectiveBase);

  const fullVisibleText = visibleTextChunks.join(' ');
  const words = fullVisibleText.split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  const readingTimeMinutes = Math.max(1, Math.ceil(wordCount / 210));
  const textBytes = new TextEncoder().encode(fullVisibleText).length;
  const htmlBytes = new TextEncoder().encode(rawHtml).length;
  const textToHtmlRatio = htmlBytes > 0 ? Number(((textBytes / htmlBytes) * 100).toFixed(1)) : 0;

  const diagnosticCorpus = `${title} ${fullVisibleText} ${noscriptChunks.join(' ')}`.toLowerCase();
  let renderNotice: string | undefined;
  if (
    /just a moment|attention required|checking your browser|verify you are human|cloudflare/i.test(
      diagnosticCorpus
    ) &&
    wordCount < 160
  ) {
    renderNotice =
      'Hedef site bot veya güvenlik doğrulaması (Cloudflare/WAF) döndürdü; mevcut meta veriler ve bağlantılar aşağıda özetlendi.';
  } else if (
    (/enable javascript|javascript is required|javascript must be enabled|tarayıcınızda javascript/i.test(
      diagnosticCorpus
    ) &&
      wordCount < 120) ||
    (wordCount < 40 && htmlBytes > 20_000)
  ) {
    renderNotice =
      'Bu sayfa içeriğini istemci tarafı JavaScript (SPA) ile oluşturuyor; Pars Motoru betikleri çalıştırmadan meta verileri ve bağlantıları ayrıştırdı.';
  }

  const internalLinkCount = links.filter((l) => l.kind === 'internal').length;
  const externalLinkCount = links.filter((l) => l.kind === 'external').length;
  const missingAltCount = images.filter((img) => !img.hasAlt).length;
  const blockedTrackers = resources.filter((r) => r.isTracker);

  // Structural diagnostics based strictly on real parsed findings
  const diagnostics: DiagnosticItem[] = [];
  const h1Count = headings.filter((h) => h.level === 1).length;
  if (h1Count === 1) {
    diagnostics.push({
      level: 'ok',
      title: 'Tek H1 ana başlık yapısı doğrulandı',
      detail: `Sayfada semantik hiyerarşiyi koruyan 1 adet H1 başlığı bulundu.`,
    });
  } else if (h1Count === 0) {
    diagnostics.push({
      level: 'uyari',
      title: 'H1 ana başlık etiketi eksik',
      detail: 'Belgede H1 başlığı tanımlanmamış; anlamsal yapı ve erişilebilirlik zayıflıyor.',
    });
  } else {
    diagnostics.push({
      level: 'uyari',
      title: `Birden fazla H1 etiketi (${h1Count} adet)`,
      detail: 'Sayfada birden fazla H1 kullanılması belge ana başlık hiyerarşisini bulanıklaştırır.',
    });
  }

  if (description.length >= 40) {
    diagnostics.push({
      level: 'ok',
      title: 'Meta açıklama özeti mevcut',
      detail: `${description.length} karakterlik yapılandırılmış meta açıklama tespit edildi.`,
    });
  } else {
    diagnostics.push({
      level: 'uyari',
      title: 'Meta açıklama eksik veya çok kısa',
      detail: 'Arama ve indeksleme özetleri için meta description etiketi önerilir.',
    });
  }

  if (blockedTrackers.length > 0) {
    diagnostics.push({
      level: 'ok',
      title: `${blockedTrackers.length} harici izleyici betiği çalıştırılmadı`,
      detail: `Wipstr Motoru üçüncü taraf JavaScript betiklerini yürütmeyerek gizliliği yerel olarak korudu.`,
    });
  } else {
    diagnostics.push({
      level: 'ok',
      title: 'Üçüncü taraf izleyici betiği tespit edilmedi',
      detail: 'Sayfa HTML kaynak kodunda bilinen reklam/analitik takip betiği bulunamadı.',
    });
  }

  if (images.length > 0 && missingAltCount > 0) {
    diagnostics.push({
      level: 'uyari',
      title: `${missingAltCount} görselde alt açıklaması eksik`,
      detail: `Toplam ${images.length} görselden ${missingAltCount} tanesi ekran okuyucu metni içermiyor.`,
    });
  }

  if (baseUrl.startsWith('http://')) {
    diagnostics.push({
      level: 'kritik',
      title: 'Şifrelenmemiş HTTP bağlantısı',
      detail: 'İçerik TLS/HTTPS yerine düz HTTP üzerinden sunuldu.',
    });
  }

  if (inlineStyleCount > 25) {
    diagnostics.push({
      level: 'uyari',
      title: `Yüksek satır içi stil yoğunluğu (${inlineStyleCount} öğe)`,
      detail: 'Çok sayıda inline style kullanımı CSSOM kural önbelleklemesini zorlaştırır.',
    });
  }

  const analysisMs = Number((performance.now() - start).toFixed(3));

  return {
    analysis: {
      title: title || ogTitle || baseUrl,
      description,
      canonical,
      baseHref,
      lang: lang || 'belirtilmemiş',
      charset,
      ogTitle,
      ogDescription,
      ogImage,
      wordCount,
      readingTimeMinutes,
      textBytes,
      htmlBytes,
      textToHtmlRatio,
      domNodeCount,
      elementCount,
      maxDomDepth,
      cssRuleCount,
      cssVarCount,
      layoutBoxCount,
      headings,
      links,
      internalLinkCount,
      externalLinkCount,
      images,
      missingAltCount,
      resources,
      blockedTrackers,
      readerParagraphs,
      diagnostics,
      metaRefreshUrl: metaRefreshUrl || undefined,
      jsonLdSummaries: jsonLdSummaries.length > 0 ? jsonLdSummaries : undefined,
      extractedItems: universalData.items.length > 0 ? universalData.items : undefined,
      noscriptHtml: universalData.noscriptHtml,
      siteSearchTemplate: universalData.siteSearchTemplate,
      renderNotice,
    },
    analysisMs,
  };
}
