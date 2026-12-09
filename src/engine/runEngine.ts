import { runCssomEngine } from './cssEngine.ts';
import { buildDomTree } from './domBuilder.ts';
import { analyzeDocument } from './fastAnalyzer.ts';
import { tokenizeHtml } from './htmlTokenizer.ts';
import { buildLayoutTree } from './layoutEngine.ts';
import type { EngineExecutionResult, NetworkMetrics } from './types.ts';

export function executeParsEngine(params: {
  url: string;
  rawHtml: string;
  externalCssList?: string[];
  network: NetworkMetrics;
  viewportWidth?: number;
  prefersDark?: boolean;
}): EngineExecutionResult {
  const {
    url,
    rawHtml,
    externalCssList = [],
    network,
    viewportWidth = 1024,
    prefersDark = false,
  } = params;

  const { tokens, tokenizationMs } = tokenizeHtml(rawHtml);
  const { document, nodeCount, elementCount, maxDepth, inlineStyles, baseHref, domBuildMs } =
    buildDomTree(tokens);
  const { cssRules, cssVarCount, cssomMs } = runCssomEngine(
    document,
    inlineStyles,
    externalCssList,
    viewportWidth,
    prefersDark
  );
  const { layoutTree, layoutBoxCount, layoutMs } = buildLayoutTree(document, viewportWidth);
  const { analysis, analysisMs } = analyzeDocument({
    documentNode: document,
    baseUrl: url,
    baseHref,
    rawHtml,
    domNodeCount: nodeCount,
    elementCount,
    maxDomDepth: maxDepth,
    cssRuleCount: cssRules.length,
    cssVarCount,
    layoutBoxCount,
  });

  const totalEngineMs = Number(
    (tokenizationMs + domBuildMs + cssomMs + layoutMs + analysisMs).toFixed(3)
  );

  return {
    url,
    viewportWidth,
    rawHtml,
    tokens,
    tokenCount: tokens.length,
    document,
    cssRules,
    layoutTree,
    analysis,
    network,
    timings: {
      networkMs: network.totalNetworkMs,
      tokenizationMs,
      domBuildMs,
      cssomMs,
      layoutMs,
      analysisMs,
      totalEngineMs,
    },
  };
}
