import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Compass } from "lucide-react";

export function NotFoundPage() {
  const { t } = useTranslation();
  return (
    <div className="page-shell flex min-h-screen flex-col items-center justify-center py-20 text-center">
      <Compass className="mb-5 h-12 w-12 text-[var(--accent)]" aria-hidden="true" />
      <h1 className="font-display text-4xl">{t("error.notFoundTitle")}</h1>
      <p className="mt-3 text-sm text-[var(--muted)]">{t("error.notFoundBody")}</p>
      <Link to="/" className="btn btn-primary mt-6">
        {t("error.backHome")}
      </Link>
    </div>
  );
}
