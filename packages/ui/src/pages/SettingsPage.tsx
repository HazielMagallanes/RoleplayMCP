import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useCampaign } from "@/components/CampaignLayout";
import { PageHeader } from "@/components/PageHeader";
import { ConnectionSettings } from "./settings/ConnectionSettings";
import { ImagePolicySettings } from "./settings/ImagePolicySettings";
import { ThemeEditor } from "./settings/ThemeEditor";
import { ThemeSidebar } from "./settings/ThemeSidebar";

export function SettingsPage() {
  const { campaign: slug, detail } = useCampaign();
  const { t } = useTranslation();
  const [theme, setTheme] = useState(detail.theme);

  return (
    <div>
      <PageHeader
        eyebrow={t("app.subtitle")}
        title={t("settings.title")}
        subtitle={t("settings.subtitle")}
      />

      <div className="mb-6">
        <ImagePolicySettings campaign={slug} detail={detail} />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
        <ThemeEditor campaign={slug} theme={theme} onThemeChange={setTheme} />
        <ThemeSidebar detail={detail} theme={theme} />
      </div>

      <ConnectionSettings />
    </div>
  );
}
