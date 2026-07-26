"use client";

import { Component, type ReactNode } from "react";

interface Props { children: ReactNode; }
interface State { hasError: boolean; message: string; }

/**
 * Top-level error boundary — catches render errors below the layout so a
 * single bad prediction card or feed load doesn't blank the whole app.
 * Also logs to console for anyone debugging via DevTools; a future upgrade
 * can push to Sentry / an /api/errors endpoint.
 */
export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || "Unknown error" };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    // eslint-disable-next-line no-console
    console.error("BankerAI render error:", error, info.componentStack);
  }

  reset = () => this.setState({ hasError: false, message: "" });

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <main className="max-w-2xl mx-auto px-4 py-16 text-center">
        <div className="card p-8 space-y-4">
          <div className="text-5xl">😅</div>
          <h1 className="font-display text-h1 font-bold text-ink-primary">
            Something broke on that page
          </h1>
          <p className="text-ink-secondary text-body-sm">
            We logged it. You can go back home and try again — the rest of the
            app is fine.
          </p>
          <details className="text-caption text-ink-tertiary text-left mt-4">
            <summary className="cursor-pointer">Show technical details</summary>
            <pre className="mt-2 p-3 bg-surface-base rounded-md overflow-x-auto text-[11px]">
              {this.state.message}
            </pre>
          </details>
          <div className="flex flex-wrap gap-2 justify-center pt-2">
            <a
              href="/"
              className="bg-gradient-brand text-white font-semibold px-5 py-2.5 rounded-lg shadow-glow-brand hover:brightness-110 transition-all"
            >
              Go home
            </a>
            <button
              onClick={this.reset}
              className="bg-surface-base border border-outline-subtle hover:border-outline-strong text-ink-primary font-semibold px-5 py-2.5 rounded-lg transition-colors"
            >
              Try again
            </button>
          </div>
        </div>
      </main>
    );
  }
}
