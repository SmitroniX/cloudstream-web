import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, RotateCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
  showDetails: boolean;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
      showDetails: false,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    this.setState({ error, errorInfo });
    console.error('Uncaught UI error:', error, errorInfo);
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  private toggleDetails = (): void => {
    this.setState((prev) => ({ showDetails: !prev.showDetails }));
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const { error, errorInfo, showDetails } = this.state;
    const technicalText = [
      error?.name ? `${error.name}: ${error.message}` : error?.message,
      error?.stack,
      errorInfo?.componentStack,
    ]
      .filter(Boolean)
      .join('\n\n');

    return (
      <div className="flex min-h-screen w-screen items-center justify-center bg-[#181C22] p-6 text-[#F3F4F6]">
        <div className="w-full max-w-lg rounded-3xl border border-white/[0.08] bg-[#14171C] p-8 text-center shadow-2xl">
          {/* Amber CloudStream Twin-Reel Emblem */}
          <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F5B82E]/15 text-[#F5B82E]">
            <svg viewBox="0 0 28 24" className="h-8 w-8" fill="currentColor">
              <rect x="2" y="2" width="11" height="20" rx="3.2" />
              <circle cx="5.2" cy="6.2" r="1.1" fill="#14171C" />
              <circle cx="5.2" cy="12" r="1.1" fill="#14171C" />
              <circle cx="5.2" cy="17.8" r="1.1" fill="#14171C" />
              <circle cx="9.8" cy="6.2" r="1.1" fill="#14171C" />
              <circle cx="9.8" cy="17.8" r="1.1" fill="#14171C" />
              <rect
                x="15"
                y="4.5"
                width="11"
                height="15"
                rx="3"
                opacity="0.92"
              />
              <polygon points="18.8,9.2 23.2,12 18.8,14.8" fill="#14171C" />
            </svg>
          </div>

          <h1 className="text-xl font-bold tracking-tight text-white">
            Something went wrong
          </h1>
          <p className="mt-2.5 text-sm leading-relaxed text-[#9CA3AF]">
            Your library and settings are safe. Reload to continue.
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex items-center gap-2 rounded-full bg-[#F5B82E] px-6 py-2.5 text-sm font-semibold text-[#14171C] shadow-lg transition-colors hover:bg-[#F7C652]"
            >
              <RotateCw className="h-4 w-4" />
              Reload App
            </button>

            <button
              type="button"
              onClick={this.toggleDetails}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-[#222730] px-4 py-2.5 text-xs font-medium text-[#9CA3AF] transition-colors hover:bg-[#2A303C] hover:text-white"
            >
              {showDetails ? 'Hide Technical Details' : 'Show Technical Details'}
              {showDetails ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          </div>

          {showDetails && (
            <div className="mt-5 text-left">
              <pre className="max-h-52 overflow-auto rounded-2xl border border-white/[0.08] bg-[#0D1014] p-4 font-mono text-[11px] leading-relaxed text-[#9CA3AF] whitespace-pre-wrap break-words">
                {technicalText || 'No additional technical details available.'}
              </pre>
            </div>
          )}
        </div>
      </div>
    );
  }
}
