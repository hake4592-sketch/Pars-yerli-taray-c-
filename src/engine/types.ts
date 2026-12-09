export type HtmlToken =
  | { type: 'doctype'; name: string }
  | { type: 'startTag'; tagName: string; attrs: Record<string, string>; selfClosing: boolean }
  | { type: 'endTag'; tagName: string }
  | { type: 'comment'; data: string }
  | { type: 'text'; data: string };

export interface ComputedStyle {
  display: string;
  color: string;
  backgroundColor: string;
  fontSize: string;
  fontWeight: string;
  fontStyle: string;
  fontFamily: string;
  lineHeight: string;
  textAlign: string;
  textTransform: string;
  letterSpacing: string;
  marginTop: string;
  marginRight: string;
  marginBottom: string;
  marginLeft: string;
  paddingTop: string;
  paddingRight: string;
  paddingBottom: string;
  paddingLeft: string;
  width: string;
  maxWidth: string;
  minWidth: string;
  height: string;
  gap: string;
  flexDirection: string;
  justifyContent: string;
  alignItems: string;
  flexWrap: string;
  gridTemplateColumns: string;
  borderColor: string;
  borderWidth: string;
  borderRadius: string;
  boxShadow: string;
  opacity: string;
  textDecoration: string;
  listStyleType: string;
  customVars?: Record<string, string>;
}

export interface MatchedRuleTrace {
  selector: string;
  specificity: [number, number, number];
  source: 'ua' | 'inline-style-tag' | 'external';
  properties: string[];
}

export interface ParsNode {
  id: number;
  nodeType: 'document' | 'element' | 'text' | 'comment';
  tagName: string;
  attrs: Record<string, string>;
  textContent: string;
  children: ParsNode[];
  parentId: number | null;
  depth: number;
  computedStyle?: ComputedStyle;
  matchedRulesCount?: number;
  matchedRules?: MatchedRuleTrace[];
}

export interface CssDeclaration {
  property: string;
  value: string;
  important: boolean;
}

export interface CssRule {
  id: number;
  selectorText: string;
  selectors: string[];
  declarations: CssDeclaration[];
  source: 'ua' | 'inline-style-tag' | 'external';
  specificity: [number, number, number];
}

export interface LayoutBox {
  id: number;
  nodeId: number;
  tagName: string;
  boxType: 'block' | 'flex' | 'grid' | 'inline' | 'text' | 'image' | 'anonymous';
  x: number;
  y: number;
  width: number;
  height: number;
  marginTop: number;
  marginRight: number;
  marginBottom: number;
  marginLeft: number;
  padding: [number, number, number, number];
  backgroundColor?: string;
  textPreview?: string;
  children: LayoutBox[];
}

export interface ExtractedLink {
  href: string;
  resolvedUrl: string;
  text: string;
  kind: 'internal' | 'external' | 'anchor' | 'blocked';
  rel: string;
}

export interface ExtractedImage {
  src: string;
  resolvedUrl: string;
  alt: string;
  hasAlt: boolean;
}

export interface ExtractedResource {
  kind: 'script' | 'stylesheet' | 'preconnect';
  url: string;
  isTracker: boolean;
  trackerVendor?: string;
}

export interface HeadingItem {
  level: number;
  text: string;
  nodeId: number;
}

export interface DiagnosticItem {
  level: 'ok' | 'uyari' | 'kritik';
  title: string;
  detail: string;
}

export interface PageAnalysisReport {
  title: string;
  description: string;
  canonical: string;
  baseHref: string;
  lang: string;
  charset: string;
  ogTitle: string;
  ogDescription: string;
  ogImage: string;
  wordCount: number;
  readingTimeMinutes: number;
  textBytes: number;
  htmlBytes: number;
  textToHtmlRatio: number;
  domNodeCount: number;
  elementCount: number;
  maxDomDepth: number;
  cssRuleCount: number;
  cssVarCount: number;
  layoutBoxCount: number;
  headings: HeadingItem[];
  links: ExtractedLink[];
  internalLinkCount: number;
  externalLinkCount: number;
  images: ExtractedImage[];
  missingAltCount: number;
  resources: ExtractedResource[];
  blockedTrackers: ExtractedResource[];
  readerParagraphs: string[];
  diagnostics: DiagnosticItem[];
  metaRefreshUrl?: string;
  jsonLdSummaries?: { type: string; headline?: string; description?: string; image?: string }[];
  extractedItems?: {
    kind: 'haber' | 'urun' | 'liste' | 'soru' | 'baglanti';
    title: string;
    subtitle?: string;
    price?: string;
    url?: string;
    image?: string;
  }[];
  noscriptHtml?: string;
  siteSearchTemplate?: string;
  renderNotice?: string;
}

export interface NetworkMetrics {
  requestedUrl: string;
  finalUrl: string;
  statusCode: number;
  statusText: string;
  contentType: string;
  dnsLookupMs: number;
  ttfbMs: number;
  downloadMs: number;
  totalNetworkMs: number;
  byteLength: number;
  cacheStatus: 'YEREL' | 'ONBELLEK_HIT' | 'CANLI_AG';
  headers: Record<string, string>;
  externalCssUrls: string[];
}

export interface EngineTimings {
  networkMs: number;
  tokenizationMs: number;
  domBuildMs: number;
  cssomMs: number;
  layoutMs: number;
  analysisMs: number;
  totalEngineMs: number;
}

export interface EngineExecutionResult {
  url: string;
  viewportWidth: number;
  rawHtml: string;
  tokens: HtmlToken[];
  tokenCount: number;
  document: ParsNode;
  cssRules: CssRule[];
  layoutTree: LayoutBox;
  analysis: PageAnalysisReport;
  network: NetworkMetrics;
  timings: EngineTimings;
}

export interface BatchUrlSummary {
  url: string;
  finalUrl: string;
  ok: boolean;
  error?: string;
  statusCode: number;
  title: string;
  networkMs: number;
  engineMs: number;
  byteLength: number;
  domNodeCount: number;
  wordCount: number;
  trackerCount: number;
  cacheStatus: string;
}
