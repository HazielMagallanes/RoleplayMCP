import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { KeyRound, Loader2 } from "lucide-react";
import { createSession } from "@/lib/api";
export function TokenGate({ onUnlocked }: { onUnlocked: () => void }) {
  const { t } = useTranslation();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!token.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await createSession(token.trim());
      onUnlocked();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("auth.error"));
      setBusy(false);
    }
  };

  return (
    <main className="page-shell flex min-h-screen items-center justify-center py-16">
      <form onSubmit={(event) => void submit(event)} className="card w-full max-w-md p-7">
        <KeyRound className="mb-4 h-8 w-8 text-[var(--accent)]" aria-hidden="true" />
        <h1 className="font-display text-2xl">{t("auth.title")}</h1>
        <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">{t("auth.body")}</p>
        <label className="mt-6 block space-y-2">
          <span className="text-xs uppercase tracking-wider text-[var(--muted)]">
            {t("auth.token")}
          </span>
          <input
            ref={inputRef}
            type="password"
            className="input"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            autoComplete="current-password"
            required
          />
        </label>
        {error && (
          <p className="mt-3 text-xs text-[var(--text)]" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary mt-5 w-full" disabled={busy}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {busy ? t("auth.checking") : t("auth.unlock")}
        </button>
      </form>
    </main>
  );
}
