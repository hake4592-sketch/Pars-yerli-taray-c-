export interface YouTubeVideoItem {
  videoId: string;
  title: string;
  channelName?: string;
  viewCount?: string;
  publishedTime?: string;
  lengthText?: string;
  thumbnailUrl: string;
}

export interface YouTubeExtractedData {
  mode: 'home' | 'search' | 'watch';
  query?: string;
  currentVideo?: {
    videoId: string;
    title: string;
    channelName?: string;
    viewCount?: string;
    dateText?: string;
    description?: string;
  };
  videos: YouTubeVideoItem[];
}

export interface TdkMeaningItem {
  anlam_sira?: string;
  anlam?: string;
  orneklerListe?: { ornek?: string; yazar?: { tam_adi?: string }[] }[];
  ozelliklerListe?: { tam_adi?: string }[];
}

export interface TdkEntryItem {
  madde: string;
  lisan?: string;
  telaffuz?: string;
  birlesikler?: string;
  anlamlarListe?: TdkMeaningItem[];
  atasozu?: { madde?: string }[];
}

function extractBalancedJsonObject(source: string, startBraceIdx: number): string | null {
  if (startBraceIdx < 0 || source[startBraceIdx] !== '{') return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  const maxScan = Math.min(source.length, startBraceIdx + 1_500_000);

  for (let i = startBraceIdx; i < maxScan; i++) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return source.slice(startBraceIdx, i + 1);
      }
    }
  }
  return null;
}

function readYtText(field: unknown): string {
  if (!field || typeof field !== 'object') return '';
  const obj = field as Record<string, unknown>;
  if (typeof obj.simpleText === 'string') return obj.simpleText;
  if (Array.isArray(obj.runs)) {
    return obj.runs
      .map((r) => (r && typeof r === 'object' && typeof (r as Record<string, unknown>).text === 'string' ? String((r as Record<string, unknown>).text) : ''))
      .join('');
  }
  return '';
}

export function extractYouTubeData(rawHtml: string, pageUrl: string): YouTubeExtractedData | null {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(pageUrl);
  } catch {
    return null;
  }
  const host = parsedUrl.hostname.toLowerCase();
  if (!host.includes('youtube.com') && !host.includes('youtu.be')) {
    return null;
  }

  const markerMatch = rawHtml.match(/(?:var\s+ytInitialData|window\["ytInitialData"\])\s*=\s*\{/);
  let data: Record<string, unknown> | null = null;
  if (markerMatch && markerMatch.index !== undefined) {
    const braceIdx = rawHtml.indexOf('{', markerMatch.index);
    const jsonSlice = extractBalancedJsonObject(rawHtml, braceIdx);
    if (jsonSlice) {
      try {
        data = JSON.parse(jsonSlice) as Record<string, unknown>;
      } catch {
        data = null;
      }
    }
  }

  const watchId = parsedUrl.searchParams.get('v') || (host.includes('youtu.be') ? parsedUrl.pathname.replace(/^\//, '') : '');
  const query = parsedUrl.searchParams.get('search_query') || undefined;
  const mode: YouTubeExtractedData['mode'] = watchId
    ? 'watch'
    : parsedUrl.pathname.startsWith('/results') || query
    ? 'search'
    : 'home';

  const videos: YouTubeVideoItem[] = [];
  const seenIds = new Set<string>();
  let currentVideo: YouTubeExtractedData['currentVideo'];

  function pushVideoRenderer(vr: Record<string, unknown>) {
    const videoId = typeof vr.videoId === 'string' ? vr.videoId : '';
    if (!videoId || seenIds.has(videoId) || videos.length >= 24) return;
    const title = readYtText(vr.title);
    if (!title) return;
    seenIds.add(videoId);
    const channelName =
      readYtText(vr.ownerText) ||
      readYtText(vr.longBylineText) ||
      readYtText(vr.shortBylineText);
    const viewCount = readYtText(vr.shortViewCountText) || readYtText(vr.viewCountText);
    const publishedTime = readYtText(vr.publishedTimeText);
    const lengthText = readYtText(vr.lengthText);

    let thumbnailUrl = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    const thumbs = (vr.thumbnail as Record<string, unknown> | undefined)?.thumbnails;
    if (Array.isArray(thumbs) && thumbs.length > 0) {
      const pick = thumbs[thumbs.length - 1] as Record<string, unknown>;
      if (typeof pick?.url === 'string' && pick.url.startsWith('http')) {
        thumbnailUrl = pick.url;
      }
    }

    videos.push({
      videoId,
      title,
      channelName: channelName || undefined,
      viewCount: viewCount || undefined,
      publishedTime: publishedTime || undefined,
      lengthText: lengthText || undefined,
      thumbnailUrl,
    });
  }

  function walkObj(node: unknown, depth: number) {
    if (!node || typeof node !== 'object' || depth > 22) return;
    if (Array.isArray(node)) {
      for (const item of node) walkObj(item, depth + 1);
      return;
    }
    const obj = node as Record<string, unknown>;
    for (const key of ['videoRenderer', 'compactVideoRenderer', 'gridVideoRenderer', 'playlistVideoRenderer']) {
      if (obj[key] && typeof obj[key] === 'object') {
        pushVideoRenderer(obj[key] as Record<string, unknown>);
      }
    }
    if (watchId && !currentVideo && obj.videoPrimaryInfoRenderer && typeof obj.videoPrimaryInfoRenderer === 'object') {
      const primary = obj.videoPrimaryInfoRenderer as Record<string, unknown>;
      const title = readYtText(primary.title);
      const vc = (primary.viewCount as Record<string, unknown> | undefined)?.videoViewCountRenderer as
        | Record<string, unknown>
        | undefined;
      const viewCount = readYtText(vc?.viewCount) || readYtText(vc?.shortViewCount);
      const dateText = readYtText(primary.dateText);
      if (title) {
        currentVideo = {
          videoId: watchId,
          title,
          viewCount: viewCount || undefined,
          dateText: dateText || undefined,
        };
      }
    }
    if (watchId && obj.videoSecondaryInfoRenderer && typeof obj.videoSecondaryInfoRenderer === 'object') {
      const secondary = obj.videoSecondaryInfoRenderer as Record<string, unknown>;
      const owner = (secondary.owner as Record<string, unknown> | undefined)?.videoOwnerRenderer as
        | Record<string, unknown>
        | undefined;
      const channelName = readYtText(owner?.title);
      const description = readYtText(secondary.attributedDescription) || readYtText(secondary.description);
      if (!currentVideo) {
        currentVideo = { videoId: watchId, title: watchId };
      }
      if (channelName) currentVideo.channelName = channelName;
      if (description) currentVideo.description = description.slice(0, 600);
    }

    for (const val of Object.values(obj)) {
      if (val && typeof val === 'object') {
        walkObj(val, depth + 1);
      }
    }
  }

  if (data) {
    walkObj(data, 0);
  }

  if (watchId && !currentVideo) {
    currentVideo = {
      videoId: watchId,
      title: `YouTube Video (${watchId})`,
    };
  }

  return {
    mode,
    query,
    currentVideo,
    videos,
  };
}

export function extractTdkData(rawHtml: string, pageUrl: string): { isTdk: boolean; query?: string; entries: TdkEntryItem[]; notFound?: boolean } | null {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(pageUrl);
  } catch {
    return null;
  }
  const host = parsedUrl.hostname.toLowerCase();
  if (!host.endsWith('sozluk.gov.tr')) return null;

  const query = parsedUrl.searchParams.get('ara') || parsedUrl.searchParams.get('kelime') || '';
  const trimmed = rawHtml.trim();
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        const entries = parsed.filter((item): item is TdkEntryItem => Boolean(item && typeof item.madde === 'string'));
        return { isTdk: true, query, entries };
      }
      if (parsed && typeof parsed === 'object' && 'error' in (parsed as Record<string, unknown>)) {
        return { isTdk: true, query, entries: [], notFound: true };
      }
    } catch {
      // fall through to TDK search shell
    }
  }

  return { isTdk: true, query, entries: [] };
}

export function tryParseJsonPayload(rawText: string): string | null {
  const trimmed = rawText.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null;
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2);
  } catch {
    return null;
  }
}

export function unwrapRedirectWrapperUrl(resolvedUrl: string): string {
  try {
    const parsed = new URL(resolvedUrl);
    const host = parsed.hostname.toLowerCase();
    if (host.includes('duckduckgo.com') && parsed.pathname.startsWith('/l/')) {
      const uddg = parsed.searchParams.get('uddg');
      if (uddg && (uddg.startsWith('http://') || uddg.startsWith('https://'))) {
        return uddg;
      }
    }
    if (host.includes('google.') && parsed.pathname === '/url') {
      const target = parsed.searchParams.get('q') || parsed.searchParams.get('url');
      if (target && (target.startsWith('http://') || target.startsWith('https://'))) {
        return target;
      }
    }
  } catch {
    // ignore malformed wrapper
  }
  return resolvedUrl;
}

export interface ExtractedPageItem {
  kind: 'haber' | 'urun' | 'liste' | 'soru' | 'baglanti';
  title: string;
  subtitle?: string;
  price?: string;
  url?: string;
  image?: string;
}

export interface UniversalSiteData {
  items: ExtractedPageItem[];
  noscriptHtml?: string;
  siteSearchTemplate?: string;
}

function resolveHttpUrlSafe(raw: string, baseUrl: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^(javascript|vbscript|data):/i.test(trimmed)) return undefined;
  try {
    const resolved = new URL(trimmed, baseUrl);
    if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
      return resolved.toString();
    }
  } catch {
    // ignore invalid URL
  }
  return undefined;
}

function pickString(val: unknown): string | undefined {
  if (typeof val === 'string') {
    const clean = val.replace(/\s+/g, ' ').trim();
    return clean || undefined;
  }
  return undefined;
}

export function extractUniversalSiteData(rawHtml: string, pageUrl: string): UniversalSiteData {
  const items: ExtractedPageItem[] = [];
  const seenTitles = new Set<string>();
  let siteSearchTemplate: string | undefined;

  const pushItem = (item: ExtractedPageItem) => {
    const title = item.title.replace(/\s+/g, ' ').trim();
    if (!title || title.length < 3 || items.length >= 24) return;
    const key = `${title.toLowerCase()}|${item.url || ''}`;
    if (seenTitles.has(key)) return;
    seenTitles.add(key);
    items.push({
      ...item,
      title: title.slice(0, 160),
      subtitle: item.subtitle?.replace(/\s+/g, ' ').trim().slice(0, 220),
    });
  };

  // 1. Extract SearchAction and structured items from JSON-LD scripts
  const jsonLdRegex = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let ldMatch: RegExpExecArray | null;
  while ((ldMatch = jsonLdRegex.exec(rawHtml)) !== null) {
    const payload = ldMatch[1]?.trim();
    if (!payload) continue;
    try {
      const parsed = JSON.parse(payload);
      const stack: unknown[] = Array.isArray(parsed) ? [...parsed] : [parsed];
      let safety = 0;
      while (stack.length > 0 && safety++ < 120) {
        const current = stack.shift();
        if (!current || typeof current !== 'object') continue;
        if (Array.isArray(current)) {
          for (const entry of current) stack.push(entry);
          continue;
        }
        const obj = current as Record<string, unknown>;
        if (Array.isArray(obj['@graph'])) {
          for (const g of obj['@graph']) stack.push(g);
        }

        const rawType = obj['@type'];
        const typeStr = Array.isArray(rawType) ? String(rawType[0] || '') : String(rawType || '');

        if (!siteSearchTemplate && obj.potentialAction) {
          const actions = Array.isArray(obj.potentialAction) ? obj.potentialAction : [obj.potentialAction];
          for (const act of actions) {
            if (!act || typeof act !== 'object') continue;
            const actObj = act as Record<string, unknown>;
            const target = actObj.target;
            const targetUrl =
              typeof target === 'string'
                ? target
                : target && typeof target === 'object'
                ? pickString((target as Record<string, unknown>).urlTemplate)
                : undefined;
            if (targetUrl && targetUrl.includes('{')) {
              const resolved = resolveHttpUrlSafe(targetUrl.replace(/\{[^}]+\}/g, 'WIPSTR_QUERY'), pageUrl);
              if (resolved) {
                siteSearchTemplate = resolved.replace('WIPSTR_QUERY', '{query}');
                break;
              }
            }
          }
        }

        if (/ItemList/i.test(typeStr) && Array.isArray(obj.itemListElement)) {
          for (const el of obj.itemListElement.slice(0, 20)) {
            if (el && typeof el === 'object') {
              const elObj = el as Record<string, unknown>;
              if (elObj.item && typeof elObj.item === 'object') {
                stack.push(elObj.item);
              } else {
                const name = pickString(elObj.name);
                const url = pickString(elObj.url) ? resolveHttpUrlSafe(String(elObj.url), pageUrl) : undefined;
                if (name) {
                  pushItem({ kind: 'liste', title: name, url });
                }
              }
            }
          }
        }

        if (/FAQPage/i.test(typeStr) && Array.isArray(obj.mainEntity)) {
          for (const q of obj.mainEntity.slice(0, 10)) {
            if (q && typeof q === 'object') {
              const qObj = q as Record<string, unknown>;
              const question = pickString(qObj.name);
              const ansObj = qObj.acceptedAnswer as Record<string, unknown> | undefined;
              const answer = ansObj ? pickString(ansObj.text) : undefined;
              if (question) {
                pushItem({ kind: 'soru', title: question, subtitle: answer });
              }
            }
          }
        }

        if (/Product/i.test(typeStr)) {
          const title = pickString(obj.name);
          const desc = pickString(obj.description);
          const offers = obj.offers as Record<string, unknown> | Record<string, unknown>[] | undefined;
          const firstOffer = Array.isArray(offers) ? offers[0] : offers;
          let price: string | undefined;
          if (firstOffer && typeof firstOffer === 'object') {
            const rawPrice = firstOffer.price ?? firstOffer.lowPrice;
            const currency = pickString(firstOffer.priceCurrency) || '';
            if (rawPrice !== undefined && rawPrice !== null) {
              price = `${String(rawPrice)} ${currency}`.trim();
            }
          }
          const rawUrl = pickString(obj.url) || (firstOffer ? pickString(firstOffer.url) : undefined);
          const url = rawUrl ? resolveHttpUrlSafe(rawUrl, pageUrl) : undefined;
          let image: string | undefined;
          if (typeof obj.image === 'string') image = resolveHttpUrlSafe(obj.image, pageUrl);
          else if (Array.isArray(obj.image) && typeof obj.image[0] === 'string') {
            image = resolveHttpUrlSafe(obj.image[0], pageUrl);
          }
          if (title) {
            pushItem({ kind: 'urun', title, subtitle: desc, price, url, image });
          }
        } else if (/Article|NewsArticle|BlogPosting/i.test(typeStr)) {
          const title = pickString(obj.headline) || pickString(obj.name);
          const desc = pickString(obj.description);
          const rawUrl = pickString(obj.url);
          const url = rawUrl ? resolveHttpUrlSafe(rawUrl, pageUrl) : undefined;
          let image: string | undefined;
          if (typeof obj.image === 'string') image = resolveHttpUrlSafe(obj.image, pageUrl);
          else if (Array.isArray(obj.image) && typeof obj.image[0] === 'string') {
            image = resolveHttpUrlSafe(obj.image[0], pageUrl);
          } else if (obj.image && typeof obj.image === 'object') {
            const imgUrl = pickString((obj.image as Record<string, unknown>).url);
            if (imgUrl) image = resolveHttpUrlSafe(imgUrl, pageUrl);
          }
          if (title) {
            pushItem({ kind: 'haber', title, subtitle: desc, url, image });
          }
        }
      }
    } catch {
      // ignore invalid JSON-LD
    }
  }

  // 2. Extract structured cards/articles/products from Next.js __NEXT_DATA__
  const nextDataMatch = rawHtml.match(/<script\b[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (nextDataMatch?.[1] && items.length < 18) {
    try {
      const nextJson = JSON.parse(nextDataMatch[1]);
      let visitedNodes = 0;
      const walkNext = (node: unknown, depth: number) => {
        if (!node || typeof node !== 'object' || depth > 9 || visitedNodes > 1200 || items.length >= 24) return;
        visitedNodes++;
        if (Array.isArray(node)) {
          for (const el of node.slice(0, 40)) walkNext(el, depth + 1);
          return;
        }
        const obj = node as Record<string, unknown>;
        const title = pickString(obj.title) || pickString(obj.headline) || pickString(obj.name);
        const rawHref = pickString(obj.url) || pickString(obj.href) || pickString(obj.slug) || pickString(obj.link);
        const desc = pickString(obj.description) || pickString(obj.summary) || pickString(obj.excerpt);
        const priceObj = obj.price;
        const priceStr =
          typeof priceObj === 'number' || typeof priceObj === 'string'
            ? String(priceObj)
            : priceObj && typeof priceObj === 'object'
            ? pickString((priceObj as Record<string, unknown>).sellingPriceText) ||
              pickString((priceObj as Record<string, unknown>).discountedPriceText)
            : undefined;
        const rawImg =
          pickString(obj.imageUrl) ||
          pickString(obj.thumbnail) ||
          (typeof obj.image === 'string' ? obj.image : undefined);

        if (title && title.length >= 8 && (rawHref || desc || priceStr)) {
          const resolvedUrl = rawHref ? resolveHttpUrlSafe(rawHref, pageUrl) : undefined;
          const resolvedImg = rawImg ? resolveHttpUrlSafe(rawImg, pageUrl) : undefined;
          pushItem({
            kind: priceStr ? 'urun' : desc ? 'haber' : 'baglanti',
            title,
            subtitle: desc,
            price: priceStr,
            url: resolvedUrl,
            image: resolvedImg,
          });
        }
        for (const val of Object.values(obj)) {
          if (val && typeof val === 'object') walkNext(val, depth + 1);
        }
      };
      walkNext((nextJson as Record<string, unknown>).props ?? nextJson, 0);
    } catch {
      // ignore malformed NEXT_DATA
    }
  }

  // 3. Collect substantial <noscript> HTML blocks for fallback rendering
  const noscriptMatches = rawHtml.match(/<noscript\b[^>]*>([\s\S]*?)<\/noscript>/gi);
  let noscriptHtml: string | undefined;
  if (noscriptMatches && noscriptMatches.length > 0) {
    const joined = noscriptMatches
      .map((block) => block.replace(/^<noscript\b[^>]*>|<\/noscript>$/gi, '').trim())
      .filter((inner) => {
        const plain = inner.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        return plain.length >= 35 && !/^(you need to enable javascript|please enable javascript)/i.test(plain);
      })
      .slice(0, 4)
      .join('\n');
    if (joined) {
      noscriptHtml = joined.slice(0, 40_000);
    }
  }

  return {
    items,
    noscriptHtml,
    siteSearchTemplate,
  };
}

