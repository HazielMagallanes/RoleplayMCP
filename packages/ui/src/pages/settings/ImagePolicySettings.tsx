import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Image as ImageIcon, Plus, X } from "lucide-react";
import { isValidImageAllowedHost } from "@roleplay/contracts";
import type { CampaignShell } from "@/lib/types";
import { updateSettings } from "@/lib/api";

type ImagePolicyDetail = Pick<
  CampaignShell,
  "autoImagesEnabled" | "allowAnyImageHost" | "imageAllowedHosts"
>;

export function ImagePolicySettings({
  campaign,
  detail,
}: {
  campaign: string;
  detail: ImagePolicyDetail;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [hostInput, setHostInput] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const settingsMutation = useMutation({
    mutationFn: (next: {
      autoImagesEnabled?: boolean;
      allowAnyImageHost?: boolean;
      imageAllowedHosts?: string[];
    }) => updateSettings(campaign, next),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["campaign", campaign] });
      setHostInput("");
    },
  });

  const addHost = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const host = hostInput.trim().toLowerCase();
    if (!isValidImageAllowedHost(host)) {
      setValidationError(t("settings.imageHostInvalid"));
      return;
    }
    setValidationError(null);
    settingsMutation.mutate({
      imageAllowedHosts: [...detail.imageAllowedHosts, host],
    });
  };

  const removeHost = (host: string) => {
    settingsMutation.mutate({
      imageAllowedHosts: detail.imageAllowedHosts.filter((entry) => entry !== host),
    });
  };

  return (
    <section className="panel p-5 sm:p-6">
      <h2 className="mb-4 flex items-center gap-2 font-display text-xl">
        <ImageIcon className="h-5 w-5 text-[var(--accent)]" aria-hidden="true" />
        {t("settings.imageSettings")}
      </h2>

      <div className="grid gap-6 lg:grid-cols-2">
        <div>
          <label className="flex cursor-pointer items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
              aria-label={t("settings.imagePolicy")}
              checked={detail.autoImagesEnabled}
              disabled={settingsMutation.isPending}
              onChange={(event) =>
                settingsMutation.mutate({ autoImagesEnabled: event.target.checked })
              }
            />
            <span>
              {detail.autoImagesEnabled
                ? t("settings.imagePolicyOn")
                : t("settings.imagePolicyOff")}
              <span className="mt-1 block text-xs text-[var(--muted)]">
                {t("settings.imagePolicyPc")}
              </span>
            </span>
          </label>

          <div className="mt-4 border-t border-[var(--border)] pt-4">
            <label className="flex cursor-pointer items-start gap-3 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
                aria-label={t("settings.imageHostAllowAny")}
                checked={detail.allowAnyImageHost}
                disabled={settingsMutation.isPending}
                onChange={(event) => {
                  const next = event.target.checked;
                  if (next && !window.confirm(t("settings.imageHostConfirm"))) return;
                  settingsMutation.mutate({ allowAnyImageHost: next });
                }}
              />
              <span>{t("settings.imageHostAllowAny")}</span>
            </label>
            {detail.allowAnyImageHost && (
              <p
                role="alert"
                className="mt-3 flex items-start gap-2 rounded-lg border border-amber-300/40 bg-amber-300/10 p-3 text-xs text-amber-100"
              >
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-amber-300"
                  aria-hidden="true"
                />
                <span>{t("settings.imageHostWarning")}</span>
              </p>
            )}
          </div>
        </div>

        <div className="border-t border-[var(--border)] pt-4 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
          <h3 className="font-display text-base">{t("settings.imageHosts")}</h3>
          <p className="mt-1 text-xs text-[var(--muted)]">{t("settings.imageHostHint")}</p>
          <p className="mt-1 text-xs text-[var(--muted)]">{t("settings.imageHostListHint")}</p>

          {detail.imageAllowedHosts.length === 0 ? (
            <p className="mt-3 text-xs text-[var(--muted)]">{t("settings.imageHostEmpty")}</p>
          ) : (
            <ul className="mt-3 flex flex-wrap gap-2" aria-label={t("settings.imageHostList")}>
              {detail.imageAllowedHosts.map((host) => (
                <li
                  key={host}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--elevated)] px-3 py-1 text-xs"
                >
                  <code>{host}</code>
                  <button
                    type="button"
                    className="rounded p-0.5 text-[var(--muted)] hover:text-[var(--text)] disabled:opacity-50"
                    aria-label={t("settings.imageHostRemove", { host })}
                    disabled={settingsMutation.isPending}
                    onClick={() => removeHost(host)}
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <form className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-end" onSubmit={addHost}>
            <label className="flex-1 space-y-1.5">
              <span className="block text-xs uppercase tracking-wider text-[var(--muted)]">
                {t("settings.imageHostInput")}
              </span>
              <input
                className="input"
                value={hostInput}
                placeholder={t("settings.imageHostPlaceholder")}
                autoComplete="off"
                disabled={settingsMutation.isPending}
                onChange={(event) => {
                  setHostInput(event.target.value);
                  if (validationError) setValidationError(null);
                }}
              />
            </label>
            <button
              type="submit"
              className="btn btn-primary shrink-0"
              disabled={settingsMutation.isPending || hostInput.trim() === ""}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t("settings.imageHostAdd")}
            </button>
          </form>
          {validationError && (
            <p role="alert" className="mt-3 text-xs text-[var(--text)]">
              {validationError}
            </p>
          )}
        </div>
      </div>

      {settingsMutation.isError && (
        <p role="alert" className="mt-3 text-xs text-[var(--text)]">
          {settingsMutation.error instanceof Error
            ? settingsMutation.error.message
            : t("common.error")}
        </p>
      )}
    </section>
  );
}
