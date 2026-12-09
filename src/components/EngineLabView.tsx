import React, { useMemo, useState } from 'react';
import { ParsDocumentRenderer } from '../engine/parsRenderer.tsx';
import { executeParsEngine } from '../engine/runEngine.ts';
import type { EngineExecutionResult } from '../engine/types.ts';

interface EngineLabViewProps {
  currentResult: EngineExecutionResult;
}

const DEFAULT_SANDBOX_HTML = `<!DOCTYPE html>
<html lang="tr">
<head>
  <title>Canlı Motor Laboratuvarı</title>
  <style>
    :root { --vurgu: #b91c1c; --zemin: #f8fafc; }
    .kutu { background-color: var(--zemin); padding: 16px; border: 1px solid #cbd5e1; border-radius: 8px; }
    #baslik { color: var(--vurgu); font-size: 24px; }
    .satir { display: flex; gap: 12px; margin-top: 10px; }
    .satir > div { background-color: #ffffff; padding: 8px; border: 1px solid #e2e8f0; border-radius: 6px; }
    .satir > div:first-child { border-color: var(--vurgu); }
  </style>
</head>
<body>
  <section class="kutu">
    <h1 id="baslik">Kendi HTML &amp; CSS Kodunuzu Test Edin</h1>
    <p>Soldaki kodu değiştirdiğiniz anda Wipstr HTML5 Tokenizer, DOM Oluşturucu, CSSOM Değişken Motoru ve Flex/Grid Layout Motoru belgeyi sıfırdan yeniden derler.</p>
    <div class="satir">
      <div><strong>1. Kart (:first-child)</strong></div>
      <div><strong>2. Kart (Flex Düzeni)</strong></div>
    </div>
  </section>
</body>
</html>`;

export const EngineLabView: React.FC<EngineLabViewProps> = ({ currentResult }) => {
  const [sandboxHtml, setSandboxHtml] = useState(DEFAULT_SANDBOX_HTML);
  const [tokenFilter, setTokenFilter] = useState<'all' | 'startTag' | 'endTag' | 'text'>('all');

  const sandboxResult = useMemo(() => {
    return executeParsEngine({
      url: 'wipstr://laboratuvar',
      rawHtml: sandboxHtml,
      viewportWidth: currentResult.viewportWidth,
      network: {
        requestedUrl: 'wipstr://laboratuvar',
        finalUrl: 'wipstr://laboratuvar',
        statusCode: 200,
        statusText: 'OK',
        contentType: 'text/html',
        dnsLookupMs: 0,
        ttfbMs: 0,
        downloadMs: 0,
        totalNetworkMs: 0,
        byteLength: sandboxHtml.length,
        cacheStatus: 'YEREL',
        headers: {},
        externalCssUrls: [],
      },
    });
  }, [sandboxHtml, currentResult.viewportWidth]);

  const visibleTokens = useMemo(() => {
    return currentResult.tokens
      .filter((t) => (tokenFilter === 'all' ? true : t.type === tokenFilter))
      .slice(0, 120);
  }, [currentResult.tokens, tokenFilter]);

  return (
    <div className="mx-auto max-w-[1360px] space-y-6">
      {/* Architecture Pipeline Overview */}
      <div className="rounded-lg border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
          Wipstr Motor Mimarisi ve Canlı HTML/CSS Laboratuvarı
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-600 dark:text-slate-400">
          Wipstr, dış tarayıcı çekirdekleri veya gömülü çerçeveler olmadan her web sayfasını beş aşamalı kendi boru hattından geçirir.
        </p>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {[
            {
              step: '01. Ağ & Önbellek',
              desc: 'SSRF korumalı DNS/HTTP istemcisi ve bellek içi LRU önbellek.',
              metric: `${currentResult.network.totalNetworkMs.toFixed(2)} ms`,
            },
            {
              step: '02. HTML5 Tokenizer',
              desc: 'Karakter tabanlı etiket, öznitelik ve genişletilmiş varlık tarayıcısı.',
              metric: `${currentResult.timings.tokenizationMs.toFixed(2)} ms · ${currentResult.tokenCount} token`,
            },
            {
              step: '03. DOM Ağacı',
              desc: 'Yığın tabanlı örtük kapatma ve <base href> çözümlemeli düğüm ağacı.',
              metric: `${currentResult.timings.domBuildMs.toFixed(2)} ms · ${currentResult.analysis.domNodeCount} düğüm`,
            },
            {
              step: '04. CSSOM Çözümleyici',
              desc: 'CSS var(--*), @media, yapısal seçici (:nth-child/:not) ve özgüllük.',
              metric: `${currentResult.timings.cssomMs.toFixed(2)} ms · ${currentResult.cssRules.length} kural · ${currentResult.analysis.cssVarCount} var`,
            },
            {
              step: '05. Flex/Grid Layout',
              desc: `${currentResult.viewportWidth}px için 2D Flex/Grid kutu geometrisi ve güvenli çizim.`,
              metric: `${(currentResult.timings.layoutMs + currentResult.timings.analysisMs).toFixed(2)} ms`,
            },
          ].map((stage) => (
            <div
              key={stage.step}
              className="rounded-md border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60"
            >
              <div className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                {stage.step}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {stage.desc}
              </p>
              <div className="mt-2 font-mono text-[11px] font-semibold tabular-nums text-red-700 dark:text-red-400">
                {stage.metric}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Live HTML/CSS Sandbox */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Canlı Girdi (Ham HTML + CSS)
            </h2>
            <span className="font-mono text-xs tabular-nums text-slate-500">
              {sandboxResult.tokenCount} token · {sandboxResult.timings.totalEngineMs.toFixed(2)} ms
            </span>
          </div>
          <textarea
            value={sandboxHtml}
            onChange={(e) => setSandboxHtml(e.target.value)}
            spellCheck={false}
            rows={15}
            className="w-full flex-1 resize-none bg-slate-50 p-4 font-mono text-xs leading-relaxed text-slate-900 focus:outline-none dark:bg-slate-950 dark:text-slate-100"
          />
        </div>

        <div className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Wipstr Motoru Anlık Çizimi
            </h2>
            <span className="font-mono text-xs tabular-nums text-slate-500">
              {sandboxResult.analysis.domNodeCount} DOM · {sandboxResult.cssRules.length} CSS kuralı
            </span>
          </div>
          <div className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto p-4 sm:p-5">
            <ParsDocumentRenderer
              documentNode={sandboxResult.document}
              baseUrl="wipstr://laboratuvar"
              selectedNodeId={null}
              onSelectNode={() => undefined}
              onNavigate={() => undefined}
            />
          </div>
        </div>
      </div>

      {/* Token Stream Inspector for Active Page */}
      <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 max-w-full">
            <h2 className="break-all font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Etkin Sayfa Token Akışı ({currentResult.url})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Toplam {currentResult.tokenCount} HTML5 tokenından ilk 120 tanesi gösteriliyor.
            </p>
          </div>
          <div className="no-scrollbar flex max-w-full items-center gap-1 overflow-x-auto rounded-md bg-slate-100 p-1 dark:bg-slate-800">
            {(
              [
                { id: 'all', label: 'Tümü' },
                { id: 'startTag', label: 'Başlangıç Etiketi' },
                { id: 'endTag', label: 'Kapanış Etiketi' },
                { id: 'text', label: 'Metin' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setTokenFilter(f.id)}
                className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  tokenFilter === f.id
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="max-h-72 overflow-y-auto rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-xs dark:border-slate-800 dark:bg-slate-950">
          {visibleTokens.map((tok, i) => (
            <div
              key={i}
              className="flex items-baseline gap-3 border-b border-slate-200/60 py-1 last:border-b-0 dark:border-slate-800/60"
            >
              <span className="w-8 shrink-0 text-right tabular-nums text-slate-400">{i + 1}</span>
              <span className="w-20 shrink-0 font-semibold text-red-700 dark:text-red-400">
                {tok.type}
              </span>
              <span className="truncate text-slate-800 dark:text-slate-200">
                {tok.type === 'startTag'
                  ? `<${tok.tagName}> ${Object.keys(tok.attrs).length ? JSON.stringify(tok.attrs) : ''}`
                  : tok.type === 'endTag'
                  ? `</${tok.tagName}>`
                  : tok.type === 'doctype'
                  ? `<!DOCTYPE ${tok.name}>`
                  : tok.data.replace(/\s+/g, ' ').trim().slice(0, 120)}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
