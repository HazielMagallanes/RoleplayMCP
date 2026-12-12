import { Component, type ErrorInfo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, RefreshCw } from "lucide-react";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  failed: boolean;
}

function ErrorFallback() {
  const { t } = useTranslation();
  return (
    <div role="alert" className="page-shell py-16">
      <div className="card mx-auto max-w-xl p-8 text-center">
        <AlertTriangle className="mx-auto mb-4 h-8 w-8 text-amber-300" aria-hidden="true" />
        <h1 className="font-display text-xl">{t("common.error")}</h1>
        <p className="mt-2 text-sm text-[var(--muted)]">{t("common.unexpectedError")}</p>
        <button type="button" className="btn mt-5" onClick={() => window.location.reload()}>
          <RefreshCw className="h-4 w-4" />
          {t("common.retry")}
        </button>
      </div>
    </div>
  );
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { failed: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { failed: true };
  }

  override componentDidCatch(error: Error, _info: ErrorInfo): void {
    // Keep diagnostics out of the browser console to avoid leaking campaign
    // content, but leave a sanitized marker for support.
    console.error("[roleplay] render error", error.name);
  }

  override render(): ReactNode {
    return this.state.failed ? <ErrorFallback /> : this.props.children;
  }
}
