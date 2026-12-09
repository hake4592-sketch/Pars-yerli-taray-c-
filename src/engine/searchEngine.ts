import type { EngineExecutionResult } from './types.ts';

export interface IndexedDocument {
  url: string;
  domain: string;
  title: string;
  description: string;
  headings: string[];
  bodyText: string;
  wordCount: number;
  outLinks: string[];
  inLinkCount: number;
  indexedAt: number;
  crawlMs: number;
  sourceType: 'yerel' | 'canli-web';
  trackerCount: number;
}

export interface SnippetSegment {
  text: string;
  highlight: boolean;
}

export interface SearchResultItem {
  url: string;
  domain: string;
  title: string;
  description: string;
  snippetSegments: SnippetSegment[];
  matchedTerms: string[];
  score: number;
  scoreBreakdown: {
    bm25: number;
    fieldMatch: number;
    authority: number;
    exactBoost: number;
  };
  wordCount: number;
  inLinkCount: number;
  trackerCount: number;
  sourceType: 'yerel' | 'canli-web';
  indexedAt: number;
}

export interface SearchResponsePayload {
  query: string;
  normalizedTerms: string[];
  appliedOperators: {
    site: string | null;
    phrases: string[];
    excluded: string[];
  };
  didYouMean: string | null;
  queryTimeMs: number;
  totalMatches: number;
  totalDocs: number;
  totalUniqueTerms: number;
  liveDiscovered?: number;
  results: SearchResultItem[];
}

export interface IndexDocumentSummary {
  url: string;
  domain: string;
  title: string;
  wordCount: number;
  inLinkCount: number;
  outLinkCount: number;
  trackerCount: number;
  sourceType: 'yerel' | 'canli-web';
  indexedAt: number;
  crawlMs: number;
}

interface PostingEntry {
  titleTf: number;
  headingTf: number;
  urlTf: number;
  descTf: number;
  bodyTf: number;
  stemOnly: boolean;
}

const TURKISH_STOP_WORDS = new Set([
  've',
  'ile',
  'bir',
  'bu',
  'şu',
  'o',
  'da',
  'de',
  'ki',
  'mi',
  'mı',
  'mu',
  'mü',
  'için',
  'gibi',
  'ama',
  'fakat',
  'ancak',
  'veya',
  'ya',
  'hem',
  'daha',
  'en',
  'çok',
  'az',
  'her',
  'ne',
  'nasıl',
  'neden',
  'olan',
  'olarak',
  'üzerine',
  'the',
  'and',
  'for',
  'that',
  'this',
  'with',
  'from',
  'are',
  'was',
  'were',
  'have',
  'has',
  'not',
  'but',
  'you',
  'your',
]);

// Ordered longest-first Turkish inflectional & derivational suffix stripping
const TURKISH_SUFFIXES = [
  'larindan',
  'lerinden',
  'larimiz',
  'lerimiz',
  'larinin',
  'lerinin',
  'dakiler',
  'dekiler',
  'takiler',
  'tekiler',
  'iyorum',
  'iyoruz',
  'iyorsun',
  'larina',
  'lerine',
  'larini',
  'lerini',
  'larida',
  'leride',
  'lardan',
  'lerden',
  'mizda',
  'mizde',
  'siniz',
  'sunuz',
  'liklar',
  'likler',
  'cilik',
  'cilik',
  'indeki',
  'indaki',
  'daki',
  'deki',
  'taki',
  'teki',
  'lari',
  'leri',
  'lar',
  'ler',
  'ndan',
  'nden',
  'dan',
  'den',
  'tan',
  'ten',
  'nin',
  'nun',
  'lik',
  'luk',
  'ici',
  'ucu',
  'iyor',
  'uyor',
  'mak',
  'mek',
  'miz',
  'muz',
  'niz',
  'nuz',
  'sin',
  'sun',
  'dir',
  'tir',
  'da',
  'de',
  'ta',
  'te',
  'ya',
  'ye',
  'yi',
  'yu',
  'in',
  'un',
  'si',
  'su',
];

export function foldTurkishAscii(input: string): string {
  return input
    .toLocaleLowerCase('tr-TR')
    .replace(/ç/g, 'c')
    .replace(/ğ/g, 'g')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ş/g, 's')
    .replace(/ü/g, 'u')
    .replace(/â/g, 'a')
    .replace(/î/g, 'i')
    .replace(/û/g, 'u');
}

export function stemTurkishFolded(foldedToken: string): string {
  if (foldedToken.length <= 4) return foldedToken;
  for (const suffix of TURKISH_SUFFIXES) {
    if (foldedToken.endsWith(suffix) && foldedToken.length - suffix.length >= 3) {
      return foldedToken.slice(0, foldedToken.length - suffix.length);
    }
  }
  return foldedToken;
}

export function tokenizeSearchText(input: string, dropStopWords = true): {
  exactTokens: string[];
  foldedTokens: string[];
  stemmedTokens: string[];
} {
  const lower = input.toLocaleLowerCase('tr-TR');
  const rawMatches = lower.match(/[a-zçğıöşüâîû0-9]+/g) ?? [];
  const exactTokens: string[] = [];
  const foldedTokens: string[] = [];
  const stemmedTokens: string[] = [];

  for (const raw of rawMatches) {
    if (raw.length < 2) continue;
    if (dropStopWords && TURKISH_STOP_WORDS.has(raw)) continue;
    const folded = foldTurkishAscii(raw);
    exactTokens.push(raw);
    foldedTokens.push(folded);
    stemmedTokens.push(stemTurkishFolded(folded));
  }

  return { exactTokens, foldedTokens, stemmedTokens };
}

export function extractBodyTextForIndex(result: EngineExecutionResult): string {
  const chunks: string[] = [];
  const IGNORE_TAGS = new Set(['head', 'script', 'style', 'noscript', 'template', 'svg']);

  function walk(node: EngineExecutionResult['document'], ignored: boolean): void {
    if (node.nodeType === 'text') {
      if (!ignored) {
        const cleaned = node.textContent.replace(/\s+/g, ' ').trim();
        if (cleaned) chunks.push(cleaned);
      }
      return;
    }
    if (node.nodeType === 'element') {
      const nextIgnored = ignored || IGNORE_TAGS.has(node.tagName);
      for (const child of node.children) {
        walk(child, nextIgnored);
      }
      return;
    }
    for (const child of node.children) {
      walk(child, ignored);
    }
  }

  walk(result.document, false);
  const full = chunks.join(' ').replace(/\s+/g, ' ').trim();
  return full.length > 45_000 ? full.slice(0, 45_000) : full;
}

export function buildIndexedDocumentFromEngine(
  result: EngineExecutionResult,
  crawlMs = 0
): IndexedDocument {
  const isLocal = result.url.startsWith('wipstr://') || result.url.startsWith('pars://');
  let domain = 'wipstr.yerli';
  if (!isLocal) {
    try {
      domain = new URL(result.url).hostname.replace(/^www\./, '');
    } catch {
      domain = result.url;
    }
  }

  const outLinks = Array.from(
    new Set(
      result.analysis.links
        .filter((l) => l.kind === 'internal' || l.kind === 'external')
        .map((l) => l.resolvedUrl)
        .filter(
          (u) =>
            u.startsWith('http://') ||
            u.startsWith('https://') ||
            u.startsWith('wipstr://') ||
            u.startsWith('pars://')
        )
    )
  ).slice(0, 120);

  return {
    url: result.url,
    domain,
    title: result.analysis.title || result.url,
    description: result.analysis.description || result.analysis.ogDescription || '',
    headings: result.analysis.headings.map((h) => h.text).slice(0, 40),
    bodyText: extractBodyTextForIndex(result),
    wordCount: result.analysis.wordCount,
    outLinks,
    inLinkCount: 0,
    indexedAt: Date.now(),
    crawlMs,
    sourceType: isLocal ? 'yerel' : 'canli-web',
    trackerCount: result.analysis.blockedTrackers.length,
  };
}

function parseSearchQueryOperators(rawQuery: string): {
  site: string | null;
  phrases: string[];
  excluded: string[];
  cleanQuery: string;
} {
  let working = rawQuery.trim();
  let site: string | null = null;
  const phrases: string[] = [];
  const excluded: string[] = [];

  // Extract quoted phrases "..."
  working = working.replace(/"([^"]+)"/g, (_full, inner: string) => {
    const p = inner.trim();
    if (p) phrases.push(p);
    return ` ${p} `;
  });

  // Extract site:domain.com
  working = working.replace(/(?:^|\s)site:([^\s]+)/gi, (_full, dom: string) => {
    site = dom.toLowerCase().replace(/^www\./, '').trim();
    return ' ';
  });

  // Extract -excluded tokens
  working = working.replace(/(?:^|\s)-([a-zA-ZçğıöşüÇĞİÖŞÜâîûÂÎÛ0-9]{2,})/g, (_full, term: string) => {
    excluded.push(foldTurkishAscii(term));
    return ' ';
  });

  return {
    site,
    phrases,
    excluded,
    cleanQuery: working.replace(/\s+/g, ' ').trim(),
  };
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 2) return 99;
  const rows = a.length + 1;
  const cols = b.length + 1;
  const dp: number[] = new Array(rows * cols).fill(0);
  for (let i = 0; i < rows; i++) dp[i * cols] = i;
  for (let j = 0; j < cols; j++) dp[j] = j;

  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i * cols + j] = Math.min(
        dp[(i - 1) * cols + j] + 1,
        dp[i * cols + (j - 1)] + 1,
        dp[(i - 1) * cols + (j - 1)] + cost
      );
    }
  }
  return dp[rows * cols - 1];
}

function buildDynamicSnippet(
  doc: IndexedDocument,
  queryTokensFolded: string[]
): SnippetSegment[] {
  const sourceText = doc.bodyText || doc.description || doc.title;
  if (!sourceText) return [{ text: doc.url, highlight: false }];

  const foldedSource = foldTurkishAscii(sourceText);
  let bestPos = 0;
  let bestHits = -1;

  if (queryTokensFolded.length > 0 && sourceText.length > 220) {
    const candidates: number[] = [];
    for (const qt of queryTokensFolded) {
      let searchFrom = 0;
      let foundCount = 0;
      while (foundCount < 6) {
        const idx = foldedSource.indexOf(qt, searchFrom);
        if (idx === -1) break;
        candidates.push(Math.max(0, idx - 50));
        searchFrom = idx + qt.length;
        foundCount++;
      }
    }

    for (const startPos of candidates) {
      const windowSlice = foldedSource.slice(startPos, startPos + 240);
      let hits = 0;
      for (const qt of queryTokensFolded) {
        if (windowSlice.includes(qt)) hits++;
      }
      if (hits > bestHits) {
        bestHits = hits;
        bestPos = startPos;
      }
    }
  }

  if (bestPos > 0) {
    const spaceAfter = sourceText.indexOf(' ', bestPos);
    if (spaceAfter !== -1 && spaceAfter - bestPos < 25) {
      bestPos = spaceAfter + 1;
    }
  }

  let excerpt = sourceText.slice(bestPos, bestPos + 230).trim();
  if (bestPos > 0) excerpt = `…${excerpt}`;
  if (bestPos + 230 < sourceText.length) excerpt = `${excerpt}…`;

  if (queryTokensFolded.length === 0) {
    return [{ text: excerpt, highlight: false }];
  }

  const segments: SnippetSegment[] = [];
  const wordRegex = /([a-zA-ZçğıöşüÇĞİÖŞÜâîûÂÎÛ0-9]+)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  const querySet = new Set(queryTokensFolded);
  const queryStems = queryTokensFolded.map((q) => stemTurkishFolded(q));

  while ((match = wordRegex.exec(excerpt)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ text: excerpt.slice(lastIndex, match.index), highlight: false });
    }
    const word = match[1];
    const foldedWord = foldTurkishAscii(word);
    const stemmedWord = stemTurkishFolded(foldedWord);
    const isMatch =
      querySet.has(foldedWord) ||
      queryStems.includes(stemmedWord) ||
      queryTokensFolded.some((qt) => qt.length >= 3 && foldedWord.startsWith(qt));
    segments.push({ text: word, highlight: isMatch });
    lastIndex = match.index + word.length;
  }

  if (lastIndex < excerpt.length) {
    segments.push({ text: excerpt.slice(lastIndex), highlight: false });
  }

  return segments;
}

export class WipstrSearchIndex {
  private docs = new Map<string, IndexedDocument>();
  private invertedIndex = new Map<string, Map<string, PostingEntry>>();
  private displayTerms = new Map<string, { display: string; df: number }>();
  private avgDocLength = 1;

  public upsertDocument(doc: IndexedDocument): void {
    this.docs.set(doc.url, doc);
    this.rebuildIndex();
  }

  public upsertMany(docs: IndexedDocument[]): void {
    for (const doc of docs) {
      this.docs.set(doc.url, doc);
    }
    this.rebuildIndex();
  }

  public upsertDiscoveredDocuments(docs: IndexedDocument[]): number {
    let addedOrUpdated = 0;
    for (const doc of docs) {
      const existing = this.docs.get(doc.url);
      if (!existing || existing.wordCount < 60) {
        if (existing) {
          doc.inLinkCount = existing.inLinkCount;
        }
        this.docs.set(doc.url, doc);
        addedOrUpdated++;
      }
    }
    if (addedOrUpdated > 0) {
      this.rebuildIndex();
    }
    return addedOrUpdated;
  }

  public clearExternal(): number {
    let removed = 0;
    for (const [url, doc] of this.docs.entries()) {
      if (doc.sourceType === 'canli-web') {
        this.docs.delete(url);
        removed++;
      }
    }
    this.rebuildIndex();
    return removed;
  }

  public getAllDocuments(): IndexedDocument[] {
    return Array.from(this.docs.values());
  }

  public hasDocument(url: string): boolean {
    return this.docs.has(url);
  }

  public suggest(prefix: string, limit = 7): string[] {
    const clean = foldTurkishAscii(prefix.trim());
    if (clean.length < 2) return [];
    const candidates: { display: string; df: number; exactPrefix: boolean }[] = [];
    for (const [folded, info] of this.displayTerms.entries()) {
      if (folded.startsWith(clean)) {
        candidates.push({ display: info.display, df: info.df, exactPrefix: true });
      } else if (clean.length >= 3 && folded.includes(clean)) {
        candidates.push({ display: info.display, df: info.df, exactPrefix: false });
      }
    }
    candidates.sort((a, b) => {
      if (a.exactPrefix !== b.exactPrefix) return a.exactPrefix ? -1 : 1;
      return b.df - a.df || a.display.length - b.display.length;
    });
    const seen = new Set<string>();
    const out: string[] = [];
    for (const c of candidates) {
      if (!seen.has(c.display)) {
        seen.add(c.display);
        out.push(c.display);
        if (out.length >= limit) break;
      }
    }
    return out;
  }

  public getStats(): {
    totalDocs: number;
    totalUniqueTerms: number;
    domains: string[];
    documents: IndexDocumentSummary[];
  } {
    const domainSet = new Set<string>();
    const documents: IndexDocumentSummary[] = [];

    for (const doc of this.docs.values()) {
      domainSet.add(doc.domain);
      documents.push({
        url: doc.url,
        domain: doc.domain,
        title: doc.title,
        wordCount: doc.wordCount,
        inLinkCount: doc.inLinkCount,
        outLinkCount: doc.outLinks.length,
        trackerCount: doc.trackerCount,
        sourceType: doc.sourceType,
        indexedAt: doc.indexedAt,
        crawlMs: doc.crawlMs,
      });
    }

    documents.sort((a, b) => b.indexedAt - a.indexedAt);

    return {
      totalDocs: this.docs.size,
      totalUniqueTerms: this.invertedIndex.size,
      domains: Array.from(domainSet).sort(),
      documents,
    };
  }

  private rebuildIndex(): void {
    this.invertedIndex.clear();
    this.displayTerms.clear();
    let totalWords = 0;

    for (const doc of this.docs.values()) {
      doc.inLinkCount = 0;
    }
    for (const doc of this.docs.values()) {
      for (const targetUrl of doc.outLinks) {
        if (targetUrl !== doc.url) {
          const target = this.docs.get(targetUrl);
          if (target) target.inLinkCount += 1;
        }
      }
    }

    const addPosting = (
      termKey: string,
      url: string,
      field: 'titleTf' | 'headingTf' | 'urlTf' | 'descTf' | 'bodyTf',
      stemOnly: boolean
    ) => {
      let postings = this.invertedIndex.get(termKey);
      if (!postings) {
        postings = new Map<string, PostingEntry>();
        this.invertedIndex.set(termKey, postings);
      }
      let entry = postings.get(url);
      if (!entry) {
        entry = { titleTf: 0, headingTf: 0, urlTf: 0, descTf: 0, bodyTf: 0, stemOnly };
        postings.set(url, entry);
      }
      if (!stemOnly) entry.stemOnly = false;
      entry[field] += 1;
    };

    const addFieldTokens = (
      url: string,
      text: string,
      field: 'titleTf' | 'headingTf' | 'urlTf' | 'descTf' | 'bodyTf'
    ) => {
      const { exactTokens, foldedTokens, stemmedTokens } = tokenizeSearchText(text, true);
      for (let i = 0; i < foldedTokens.length; i++) {
        const folded = foldedTokens[i];
        const stem = stemmedTokens[i];
        const exact = exactTokens[i];
        addPosting(folded, url, field, false);
        if (stem && stem !== folded) {
          addPosting(stem, url, field, true);
        }
        if (field !== 'urlTf' && exact.length >= 3) {
          const prev = this.displayTerms.get(folded);
          if (!prev) {
            this.displayTerms.set(folded, { display: exact, df: 1 });
          }
        }
      }
    };

    for (const doc of this.docs.values()) {
      totalWords += Math.max(1, doc.wordCount);
      addFieldTokens(doc.url, doc.title, 'titleTf');
      addFieldTokens(doc.url, doc.headings.join(' '), 'headingTf');
      addFieldTokens(doc.url, doc.url.replace(/[/:.?=&_-]+/g, ' '), 'urlTf');
      addFieldTokens(doc.url, doc.description, 'descTf');
      addFieldTokens(doc.url, doc.bodyText, 'bodyTf');
    }

    // Update displayTerms document frequency for autocomplete ranking
    for (const [folded, info] of this.displayTerms.entries()) {
      const postings = this.invertedIndex.get(folded);
      if (postings) info.df = postings.size;
    }

    this.avgDocLength = this.docs.size > 0 ? totalWords / this.docs.size : 1;
  }

  private findDidYouMean(queryTerms: string[]): string | null {
    if (queryTerms.length === 0) return null;
    let changed = false;
    const corrected: string[] = [];

    for (const q of queryTerms) {
      if (this.invertedIndex.has(q) || q.length < 3) {
        corrected.push(q);
        continue;
      }
      let bestTerm = q;
      let bestDist = 3;
      let bestDf = 0;

      for (const [candidate, info] of this.displayTerms.entries()) {
        const dist = levenshteinDistance(q, candidate);
        if (dist > 0 && dist <= 2) {
          if (dist < bestDist || (dist === bestDist && info.df > bestDf)) {
            bestDist = dist;
            bestDf = info.df;
            bestTerm = info.display;
          }
        }
      }
      if (bestTerm !== q) changed = true;
      corrected.push(bestTerm);
    }

    return changed ? corrected.join(' ') : null;
  }

  public search(
    rawQuery: string,
    options: { domainFilter?: string; sourceFilter?: 'all' | 'yerel' | 'canli-web'; limit?: number } = {}
  ): SearchResponsePayload {
    const start = performance.now();
    const { domainFilter = '', sourceFilter = 'all', limit = 25 } = options;

    const ops = parseSearchQueryOperators(rawQuery);
    const effectiveDomain = ops.site || domainFilter;

    let { exactTokens, foldedTokens, stemmedTokens } = tokenizeSearchText(ops.cleanQuery, true);
    if (foldedTokens.length === 0 && ops.cleanQuery.length > 0) {
      const fallback = tokenizeSearchText(ops.cleanQuery, false);
      exactTokens = fallback.exactTokens;
      foldedTokens = fallback.foldedTokens;
      stemmedTokens = fallback.stemmedTokens;
    }

    const uniqueQueryTerms = Array.from(new Set(foldedTokens));
    const N = this.docs.size;

    const passesOperators = (doc: IndexedDocument): boolean => {
      if (effectiveDomain && !doc.domain.includes(effectiveDomain)) return false;
      if (sourceFilter !== 'all' && doc.sourceType !== sourceFilter) return false;

      if (ops.excluded.length > 0) {
        const docTextFolded = foldTurkishAscii(`${doc.title} ${doc.description} ${doc.bodyText}`);
        for (const ex of ops.excluded) {
          if (docTextFolded.includes(ex)) return false;
        }
      }

      if (ops.phrases.length > 0) {
        const docTextFolded = foldTurkishAscii(`${doc.title} ${doc.description} ${doc.bodyText}`);
        for (const phrase of ops.phrases) {
          if (!docTextFolded.includes(foldTurkishAscii(phrase))) return false;
        }
      }

      return true;
    };

    if (uniqueQueryTerms.length === 0 || N === 0) {
      const all = Array.from(this.docs.values())
        .filter(passesOperators)
        .sort((a, b) => b.inLinkCount - a.inLinkCount || b.indexedAt - a.indexedAt)
        .slice(0, limit)
        .map((doc) => ({
          url: doc.url,
          domain: doc.domain,
          title: doc.title,
          description: doc.description,
          snippetSegments: buildDynamicSnippet(doc, []),
          matchedTerms: [],
          score: Number((1 + doc.inLinkCount * 0.2).toFixed(2)),
          scoreBreakdown: {
            bm25: 0,
            fieldMatch: 0,
            authority: Number((doc.inLinkCount * 0.2).toFixed(2)),
            exactBoost: 0,
          },
          wordCount: doc.wordCount,
          inLinkCount: doc.inLinkCount,
          trackerCount: doc.trackerCount,
          sourceType: doc.sourceType,
          indexedAt: doc.indexedAt,
        }));

      return {
        query: rawQuery,
        normalizedTerms: [],
        appliedOperators: { site: ops.site, phrases: ops.phrases, excluded: ops.excluded },
        didYouMean: null,
        queryTimeMs: Number((performance.now() - start).toFixed(3)),
        totalMatches: all.length,
        totalDocs: this.docs.size,
        totalUniqueTerms: this.invertedIndex.size,
        results: all,
      };
    }

    const k1 = 1.5;
    const b = 0.65;

    const candidateScores = new Map<
      string,
      {
        bm25: number;
        fieldMatch: number;
        matchedTerms: Set<string>;
      }
    >();

    for (let qIdx = 0; qIdx < uniqueQueryTerms.length; qIdx++) {
      const qTerm = uniqueQueryTerms[qIdx];
      const qStem = stemTurkishFolded(qTerm);
      const matchedIndexKeys: { term: string; factor: number }[] = [];

      if (this.invertedIndex.has(qTerm)) {
        matchedIndexKeys.push({ term: qTerm, factor: 1.0 });
      }
      if (qStem !== qTerm && this.invertedIndex.has(qStem)) {
        matchedIndexKeys.push({ term: qStem, factor: 0.82 });
      }
      if (qTerm.length >= 3) {
        for (const indexTerm of this.invertedIndex.keys()) {
          if (indexTerm !== qTerm && indexTerm !== qStem && indexTerm.startsWith(qTerm)) {
            matchedIndexKeys.push({ term: indexTerm, factor: 0.72 });
          }
        }
      }

      for (const { term, factor } of matchedIndexKeys) {
        const postings = this.invertedIndex.get(term);
        if (!postings) continue;

        const df = postings.size;
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));

        for (const [url, p] of postings.entries()) {
          const doc = this.docs.get(url);
          if (!doc || !passesOperators(doc)) continue;

          const stemPenalty = p.stemOnly && factor === 1.0 ? 0.85 : 1.0;
          const effFactor = factor * stemPenalty;

          const weightedTf =
            p.titleTf * 4.5 +
            p.headingTf * 2.8 +
            p.urlTf * 2.4 +
            p.descTf * 1.9 +
            p.bodyTf * 1.0;

          const dl = Math.max(10, doc.wordCount);
          const norm = 1 - b + b * (dl / Math.max(1, this.avgDocLength));
          const termBm25 = idf * ((weightedTf * (k1 + 1)) / (weightedTf + k1 * norm)) * effFactor;

          const fieldBonus =
            (p.titleTf > 0 ? 1.8 : 0) +
            (p.headingTf > 0 ? 1.1 : 0) +
            (p.urlTf > 0 ? 0.9 : 0) +
            (p.descTf > 0 ? 0.7 : 0);

          let acc = candidateScores.get(url);
          if (!acc) {
            acc = { bm25: 0, fieldMatch: 0, matchedTerms: new Set() };
            candidateScores.set(url, acc);
          }
          acc.bm25 += termBm25;
          acc.fieldMatch += fieldBonus * effFactor;
          acc.matchedTerms.add(qTerm);
        }
      }
    }

    const foldedFullQuery = foldTurkishAscii(ops.cleanQuery);
    const results: SearchResultItem[] = [];

    for (const [url, acc] of candidateScores.entries()) {
      const doc = this.docs.get(url);
      if (!doc) continue;

      const coverage = acc.matchedTerms.size / uniqueQueryTerms.length;
      const coverageMultiplier = 0.65 + 0.55 * coverage;

      let exactBoost = 0;
      if (uniqueQueryTerms.length > 1) {
        if (foldTurkishAscii(doc.title).includes(foldedFullQuery)) {
          exactBoost += 4.2;
        } else if (foldTurkishAscii(doc.bodyText).includes(foldedFullQuery)) {
          exactBoost += 2.1;
        }
      } else if (exactTokens[0] && doc.title.toLocaleLowerCase('tr-TR').includes(exactTokens[0])) {
        exactBoost += 1.4;
      }

      if (ops.phrases.length > 0) {
        exactBoost += 2.5 * ops.phrases.length;
      }

      const authorityBoost = Number(Math.min(2.5, Math.log1p(doc.inLinkCount) * 0.9).toFixed(2));
      const totalScore =
        (acc.bm25 + acc.fieldMatch) * coverageMultiplier + exactBoost + authorityBoost;

      results.push({
        url: doc.url,
        domain: doc.domain,
        title: doc.title,
        description: doc.description,
        snippetSegments: buildDynamicSnippet(doc, uniqueQueryTerms),
        matchedTerms: Array.from(acc.matchedTerms),
        score: Number(totalScore.toFixed(2)),
        scoreBreakdown: {
          bm25: Number(acc.bm25.toFixed(2)),
          fieldMatch: Number(acc.fieldMatch.toFixed(2)),
          authority: authorityBoost,
          exactBoost: Number(exactBoost.toFixed(2)),
        },
        wordCount: doc.wordCount,
        inLinkCount: doc.inLinkCount,
        trackerCount: doc.trackerCount,
        sourceType: doc.sourceType,
        indexedAt: doc.indexedAt,
      });
    }

    results.sort((a, b) => b.score - a.score || b.inLinkCount - a.inLinkCount);
    const sliced = results.slice(0, limit);
    const didYouMean = sliced.length === 0 ? this.findDidYouMean(uniqueQueryTerms) : null;

    return {
      query: rawQuery,
      normalizedTerms: stemmedTokens,
      appliedOperators: { site: ops.site, phrases: ops.phrases, excluded: ops.excluded },
      didYouMean,
      queryTimeMs: Number((performance.now() - start).toFixed(3)),
      totalMatches: results.length,
      totalDocs: this.docs.size,
      totalUniqueTerms: this.invertedIndex.size,
      results: sliced,
    };
  }
}
