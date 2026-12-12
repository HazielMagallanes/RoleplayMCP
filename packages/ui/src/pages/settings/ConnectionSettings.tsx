import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Clipboard, KeyRound, Save } from "lucide-react";
import { clearSession, createSession } from "@/lib/api";

export function ConnectionSettings() {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const [token, setToken] = useState("");
  const [tokenSaved, setTokenSaved] = useState(false);
  const [tokenBusy, setTokenBusy] = useState(false);
  const [tokenError, setTokenError] = useState<string | null>(null);

  const mcpSnippet = `{
  "mcp": {
    "servers": {
      "roleplay": {
        "type": "local",
        "command": ["node", "/absolute/path/to/RoleplayMCP/packages/mcp/dist/index.js"],
        "environment": {
          "DATABASE_URL": "postgresql://roleplay:roleplay@127.0.0.1:55432/roleplay"
        }
      }
    }
  }
}`;
  const httpUrl = `${window.location.origin}/mcp`;

  const saveToken = async () => {
    setTokenError(null);
    setTokenBusy(true);
    try {
      if (token.trim()) {
        await createSession(token.trim());
        setToken("");
      } else {
        await clearSession();
        window.location.reload();
        return;
      }
      setTokenSaved(true);
      window.setTimeout(() => setTokenSaved(false), 1800);
    } catch (error) {
      setTokenError(error instanceof Error ? error.message : t("auth.error"));
    } finally {
      setTokenBusy(false);
    }
  };

  const copySnippet = async () => {
    try {
      await navigator.clipboard.writeText(mcpSnippet);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <>
      <section className="panel mt-6 p-5">
        <h2 className="mb-3 flex items-center gap-2 font-display text-lg">
          <KeyRound className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
          {t("settings.apiToken")}
        </h2>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="password"
            className="input"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            placeholder={t("settings.tokenPlaceholder")}
            autoComplete="off"
            aria-label={t("settings.apiToken")}
            disabled={tokenBusy}
          />
          <button
            type="button"
            className="btn shrink-0"
            disabled={tokenBusy}
            onClick={() => void saveToken()}
          >
            {tokenSaved ? <Check className="h-4 w-4" /> : <Save className="h-4 w-4" />}
            {tokenBusy
              ? t("common.loading")
              : tokenSaved
                ? t("settings.tokenSaved")
                : t("settings.saveToken")}
          </button>
        </div>
        {tokenError && (
          <p role="alert" className="mt-2 text-xs text-[var(--text)]">
            {tokenError}
          </p>
        )}
        <p className="mt-2 text-xs text-[var(--muted)]">{t("settings.apiTokenHint")}</p>
      </section>

      <section className="card mt-6 p-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl">{t("settings.mcpConfig")}</h2>
            <p className="mt-1 text-sm text-[var(--muted)]">{t("settings.mcpConfigHint")}</p>
          </div>
          <button type="button" className="btn text-xs" onClick={() => void copySnippet()}>
            {copied ? <Check className="h-3.5 w-3.5" /> : <Clipboard className="h-3.5 w-3.5" />}
            {copied ? t("common.saved") : t("settings.copyConfig")}
          </button>
        </div>
        <pre className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--bg)] p-4 text-xs leading-relaxed text-[var(--muted)]">
          {mcpSnippet}
        </pre>
        <p className="mt-3 text-xs text-[var(--muted)]">
          HTTP MCP: <code className="text-[var(--accent)]">{httpUrl}</code>
        </p>
      </section>

      <section className="panel mt-6 p-5">
        <h2 className="font-display text-lg">{t("settings.dangerZone")}</h2>
        <p className="mt-2 text-sm text-[var(--muted)]">{t("settings.dangerHint")}</p>
        <button
          type="button"
          className="btn mt-4"
          onClick={() => {
            if (!window.confirm(t("settings.lockConfirm"))) return;
            void clearSession()
              .catch(() => undefined)
              .finally(() => window.location.reload());
          }}
        >
          <KeyRound className="h-4 w-4" />
          {t("settings.lockCodex")}
        </button>
      </section>
    </>
  );
}
