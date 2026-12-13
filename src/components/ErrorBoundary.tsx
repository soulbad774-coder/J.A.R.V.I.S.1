import React from 'react';
import { OctagonAlert, RotateCcw, Server } from 'lucide-react';
import { clearServerUrl } from '../utils/serverConfig';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

/**
 * Top-level crash boundary so WebView / APK edge cases never leave the user
 * on a blank screen — always offers instant reload and server URL reset.
 */
export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error instanceof Error ? error.message : 'Unexpected interface error.',
    };
  }

  componentDidCatch(_error: unknown): void {
    // Error state is already rendered gracefully by the recovery panel
  }

  handleReload = () => {
    this.setState({ hasError: false, errorMessage: '' });
    try {
      window.location.reload();
    } catch {
      // Ignore reload failure in restricted WebViews
    }
  };

  handleResetServerAndReload = () => {
    clearServerUrl();
    this.handleReload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-[#050811] text-slate-100 flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#080E1E] p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-full bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400 shrink-0">
              <OctagonAlert className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-base font-semibold text-slate-100">
                J.A.R.V.I.S. Recovery Mode
              </h1>
              <p className="text-xs text-slate-400">
                The interface caught an unexpected runtime error and prevented a crash.
              </p>
            </div>
          </div>

          {this.state.errorMessage && (
            <p className="rounded-lg border border-slate-800 bg-[#050811] p-3 text-xs font-mono text-slate-300 break-words">
              {this.state.errorMessage}
            </p>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <button
              type="button"
              onClick={this.handleReload}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-sky-500 px-4 py-2.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reload J.A.R.V.I.S.</span>
            </button>
            <button
              type="button"
              onClick={this.handleResetServerAndReload}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-medium text-slate-200 hover:border-sky-500/50 cursor-pointer"
            >
              <Server className="h-3.5 w-3.5" />
              <span>Reset Server URL</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
