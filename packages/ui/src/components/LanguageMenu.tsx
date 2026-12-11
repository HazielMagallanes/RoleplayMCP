import { useTranslation } from "react-i18next";
import { Languages } from "lucide-react";
import { SUPPORTED_LANGUAGES, setLanguage, type LanguageCode } from "@/i18n";

export function LanguageMenu() {
  const { i18n, t } = useTranslation();
  const current = SUPPORTED_LANGUAGES.some((language) => language.code === i18n.language)
    ? i18n.language
    : "en";
  return (
    <label className="inline-flex items-center gap-2 text-xs text-[var(--muted)]">
      <Languages className="h-4 w-4" aria-hidden="true" />
      <span>{t("common.language")}</span>
      <select
        className="select w-auto py-1.5 pr-7 text-xs"
        value={current}
        aria-label={t("common.language")}
        onChange={(event) => void setLanguage(event.target.value as LanguageCode)}
      >
        {SUPPORTED_LANGUAGES.map((language) => (
          <option key={language.code} value={language.code}>
            {language.label}
          </option>
        ))}
      </select>
    </label>
  );
}
