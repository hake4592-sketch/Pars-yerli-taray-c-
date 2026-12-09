import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'Beklenmeyen bir uygulama hatası oluştu.',
    };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
          <div className="w-full max-w-md space-y-3 rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h1 className="font-display text-lg font-bold text-red-700 dark:text-red-400">
              Uygulama Kurtarma Ekranı
            </h1>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Oturum veya veri erişimi sırasında bir sorun algılandı. Sayfayı yenileyerek devam edebilirsiniz.
            </p>
            <div className="max-h-32 overflow-auto rounded border border-slate-200 bg-slate-50 p-2.5 font-mono text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
              {this.state.message}
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-md bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800"
            >
              Uygulamayı Yenile
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
