import { Component, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

interface ErrorBoundaryState {
  error: Error | null;
}

class RootErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  public state: ErrorBoundaryState = { error: null };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Runtime render failure:', error, info);
  }

  public render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen w-full flex items-center justify-center bg-[#08090B] text-[#F1ECE2] p-6">
          <div className="max-w-md w-full border border-[#C6A667]/45 bg-[#101216] p-6">
            <div className="text-[11px] uppercase tracking-[0.2em] text-[#C6A667]">
              JAMES BOND
            </div>
            <h1 className="mt-2 text-lg font-semibold">Viewport Recovery Required</h1>
            <p className="mt-2 text-xs text-[#CFC7B8] leading-relaxed">
              {this.state.error.message || 'An unexpected interface error occurred.'}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 px-4 py-2 bg-[#C6A667] text-[#08090B] text-xs font-semibold cursor-pointer"
            >
              Reload Prototype
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <RootErrorBoundary>
      <App />
    </RootErrorBoundary>
  );
}
