import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  BookOpen,
  ChevronDown,
  Flag,
  Globe2,
  LayoutDashboard,
  Menu,
  MessageSquare,
  Package,
  ScrollText,
  Settings,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { NavLink, Outlet, useNavigate, useOutletContext, useParams } from "react-router-dom";
import { getCampaignMeta, listCampaigns } from "@/lib/api";
import { getDesktopConfig } from "@/lib/backend";
import type { CampaignShell } from "@/lib/types";
import { applyTheme } from "@/lib/theme";
import { cn, formatDate, formatWorldDate } from "@/lib/format";
import { useMediaQuery } from "@/lib/hooks";
import { LanguageMenu } from "./LanguageMenu";
import { ErrorState, PageLoading } from "./States";

export interface CampaignOutletContext {
  campaign: string;
  detail: CampaignShell;
}

export function useCampaign(): CampaignOutletContext {
  return useOutletContext<CampaignOutletContext>();
}

export function CampaignLayout() {
  const { campaign: campaignSlug } = useParams<{ campaign: string }>();
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const isMobile = useMediaQuery("(max-width: 1023px)");
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);

  const overviewQuery = useQuery({
    queryKey: ["campaign", campaignSlug],
    queryFn: () => getCampaignMeta(campaignSlug!),
    enabled: Boolean(campaignSlug),
  });
  const campaignsQuery = useQuery({ queryKey: ["campaigns"], queryFn: listCampaigns });

  const overview = overviewQuery.data;
  useEffect(() => {
    if (overview) applyTheme(overview.theme);
  }, [overview]);

  useEffect(() => {
    if (!menuOpen || !isMobile) return;
    const sidebar = sidebarRef.current!;
    const menuButton = menuButtonRef.current;
    const focusable = sidebar.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    focusable[0]?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        return;
      }
      if (event.key !== "Tab" || focusable.length === 0) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      menuButton?.focus();
    };
  }, [menuOpen, isMobile]);

  if (overviewQuery.isLoading) {
    return (
      <div className="page-shell py-10">
        <PageLoading />
      </div>
    );
  }
  if (overviewQuery.isError || !overview) {
    return (
      <div className="page-shell py-10">
        <ErrorState error={overviewQuery.error} onRetry={() => void overviewQuery.refetch()} />
      </div>
    );
  }

  const campaign = overview;
  const navItems = [
    { to: `/c/${campaign.slug}`, label: t("nav.overview"), icon: LayoutDashboard, end: true },
    { to: `/c/${campaign.slug}/characters`, label: t("nav.characters"), icon: Users },
    { to: `/c/${campaign.slug}/factions`, label: t("nav.factions"), icon: Flag },
    { to: `/c/${campaign.slug}/items`, label: t("nav.items"), icon: Package },
    { to: `/c/${campaign.slug}/skills`, label: t("nav.skills"), icon: Sparkles },
    { to: `/c/${campaign.slug}/timeline`, label: t("nav.timeline"), icon: ScrollText },
    { to: `/c/${campaign.slug}/world`, label: t("nav.world"), icon: Globe2 },
    ...(getDesktopConfig()
      ? [{ to: `/c/${campaign.slug}/chat`, label: t("nav.chat"), icon: MessageSquare }]
      : []),
    { to: `/c/${campaign.slug}/settings`, label: t("nav.settings"), icon: Settings },
  ];

  const worldDate = formatWorldDate(
    campaign.worldYear,
    campaign.worldDateLabel,
    campaign.worldTimeOfDay,
    t("overview.undated"),
    t("common.yearLabel"),
  );
  const lastSaved = formatDate(campaign.lastPlayedAt ?? campaign.updatedAt, i18n.language);

  return (
    <div className="min-h-screen lg:flex">
      <a href="#main-content" className="skip-link">
        {t("common.skipToContent")}
      </a>
      {menuOpen && (
        <button
          type="button"
          aria-label={t("common.close")}
          className="fixed inset-0 z-30 bg-black/60 lg:hidden"
          onClick={() => setMenuOpen(false)}
        />
      )}
      <aside
        id="campaign-sidebar"
        ref={sidebarRef}
        aria-label={t("nav.campaignSidebar")}
        aria-hidden={isMobile && !menuOpen ? true : undefined}
        inert={isMobile && !menuOpen ? true : undefined}
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-72 shrink-0 flex-col border-r border-[var(--border)] bg-[color-mix(in_srgb,var(--bg)_94%,transparent)] p-4 backdrop-blur transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0",
          menuOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="mb-6 flex items-start justify-between gap-3">
          <div>
            <p className="text-[0.65rem] uppercase tracking-[0.24em] text-[var(--accent)]">
              {t("app.subtitle")}
            </p>
            <h2 className="font-display text-2xl leading-tight">{campaign.name}</h2>
            <p className="mt-1 text-xs text-[var(--muted)]">{campaign.genre ?? campaign.system}</p>
          </div>
          <button
            type="button"
            className="btn btn-ghost p-1.5 lg:hidden"
            onClick={() => setMenuOpen(false)}
            aria-label={t("common.close")}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {campaignsQuery.data && campaignsQuery.data.campaigns.length > 1 && (
          <label className="relative mb-4 block">
            <span className="sr-only">{t("nav.campaigns")}</span>
            <select
              className="select appearance-none pr-8"
              value={campaign.slug}
              onChange={(event) => {
                setMenuOpen(false);
                void navigate(`/c/${event.target.value}`);
              }}
              aria-label={t("nav.campaigns")}
            >
              {campaignsQuery.data.campaigns.map((entry) => (
                <option key={entry.id} value={entry.slug}>
                  {entry.name}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2 top-2.5 h-4 w-4 text-[var(--muted)]" />
          </label>
        )}

        <nav aria-label={t("nav.main")} className="flex flex-1 flex-col gap-1">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => cn("nav-link", isActive && "nav-link-active")}
              onClick={() => setMenuOpen(false)}
            >
              <item.icon className="h-4 w-4" aria-hidden="true" />
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="mt-6 space-y-3 border-t border-[var(--border)] pt-4">
          <div>
            <p className="text-[0.65rem] uppercase tracking-[0.18em] text-[var(--muted)]">
              {t("overview.worldDate")}
            </p>
            <p className="mt-0.5 text-sm text-[var(--text)]">{worldDate}</p>
          </div>
          <div>
            <p className="text-[0.65rem] uppercase tracking-[0.18em] text-[var(--muted)]">
              {t("common.lastSaved")}
            </p>
            <p className="mt-0.5 text-xs text-[var(--text)]">{lastSaved}</p>
          </div>
          <LanguageMenu />
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-[var(--border)] bg-[color-mix(in_srgb,var(--bg)_86%,transparent)] px-4 py-3 backdrop-blur lg:px-8">
          <button
            ref={menuButtonRef}
            type="button"
            className="btn btn-ghost p-2 lg:hidden"
            onClick={() => setMenuOpen(true)}
            aria-label={t("nav.main")}
            aria-expanded={menuOpen}
            aria-controls="campaign-sidebar"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs text-[var(--muted)]">{campaign.name}</p>
            <p className="truncate font-display text-sm text-[var(--text)]">{worldDate}</p>
          </div>
          <BookOpen className="hidden h-4 w-4 text-[var(--accent)] sm:block" aria-hidden="true" />
          <span className="hidden text-xs text-[var(--muted)] sm:block">{t("app.subtitle")}</span>
        </header>

        <main id="main-content" tabIndex={-1} className="page-shell py-8 lg:py-10">
          <Outlet
            key={campaign.slug}
            context={{ campaign: campaign.slug, detail: campaign } satisfies CampaignOutletContext}
          />
        </main>
      </div>
    </div>
  );
}
