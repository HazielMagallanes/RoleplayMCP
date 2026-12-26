import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes, useLocation } from "react-router-dom";
import { lazy, Suspense, useEffect, useState } from "react";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { TokenGate } from "@/components/TokenGate";
import { PageLoading } from "@/components/States";
import { getSession } from "@/lib/api";
import { CampaignLayout } from "@/components/CampaignLayout";
const HomePage = lazy(() => import("@/pages/HomePage").then((m) => ({ default: m.HomePage })));
const OverviewPage = lazy(() =>
  import("@/pages/OverviewPage").then((m) => ({ default: m.OverviewPage })),
);
const CharactersPage = lazy(() =>
  import("@/pages/CharactersPage").then((m) => ({ default: m.CharactersPage })),
);
const CharacterDetailPage = lazy(() =>
  import("@/pages/CharacterDetailPage").then((m) => ({ default: m.CharacterDetailPage })),
);
const ItemsPage = lazy(() => import("@/pages/ItemsPage").then((m) => ({ default: m.ItemsPage })));
const SkillsPage = lazy(() =>
  import("@/pages/SkillsPage").then((m) => ({ default: m.SkillsPage })),
);
const FactionsPage = lazy(() =>
  import("@/pages/FactionsPage").then((m) => ({ default: m.FactionsPage })),
);
const FactionDetailPage = lazy(() =>
  import("@/pages/FactionDetailPage").then((m) => ({ default: m.FactionDetailPage })),
);
const TimelinePage = lazy(() =>
  import("@/pages/TimelinePage").then((m) => ({ default: m.TimelinePage })),
);
const WorldPage = lazy(() => import("@/pages/WorldPage").then((m) => ({ default: m.WorldPage })));
const SettingsPage = lazy(() =>
  import("@/pages/SettingsPage").then((m) => ({ default: m.SettingsPage })),
);
const NotFoundPage = lazy(() =>
  import("@/pages/NotFoundPage").then((m) => ({ default: m.NotFoundPage })),
);
const ChatPage = lazy(() => import("@/pages/ChatPage").then((m) => ({ default: m.ChatPage })));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: 1,
      refetchOnWindowFocus: true,
    },
  },
});

function ScrollToTop() {
  const location = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
    document.getElementById("main-content")?.focus({ preventScroll: true });
  }, [location.pathname]);
  return null;
}

export function App() {
  const [authState, setAuthState] = useState<"checking" | "ready" | "locked">("checking");

  useEffect(() => {
    // Tokens from pre-cookie builds must not remain readable by scripts.
    try {
      localStorage.removeItem("roleplay.apiToken");
    } catch {
      // Storage may be blocked; the app still uses the HttpOnly cookie.
    }
    let cancelled = false;
    void (async () => {
      try {
        const session = await getSession();
        if (!cancelled) {
          setAuthState(session.tokenRequired && !session.authenticated ? "locked" : "ready");
        }
      } catch {
        // Let the app render its normal error state; the API will surface the
        // actual failure instead of trapping the user on the unlock screen.
        if (!cancelled) setAuthState("ready");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onUnauthorized = () => setAuthState("locked");
    window.addEventListener("roleplay:unauthorized", onUnauthorized);
    return () => window.removeEventListener("roleplay:unauthorized", onUnauthorized);
  }, []);

  if (authState === "checking") {
    return (
      <div className="page-shell py-16">
        <PageLoading />
      </div>
    );
  }
  if (authState === "locked") {
    return <TokenGate onUnlocked={() => window.location.reload()} />;
  }

  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ScrollToTop />
        <ErrorBoundary>
          <Suspense
            fallback={
              <div className="page-shell py-10">
                <PageLoading />
              </div>
            }
          >
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/c/:campaign" element={<CampaignLayout />}>
                <Route index element={<OverviewPage />} />
                <Route path="characters" element={<CharactersPage />} />
                <Route path="characters/:character" element={<CharacterDetailPage />} />
                <Route path="items" element={<ItemsPage />} />
                <Route path="skills" element={<SkillsPage />} />
                <Route path="factions" element={<FactionsPage />} />
                <Route path="factions/:faction" element={<FactionDetailPage />} />
                <Route path="timeline" element={<TimelinePage />} />
                <Route path="world" element={<WorldPage />} />
                <Route path="chat" element={<ChatPage />} />
                <Route path="settings" element={<SettingsPage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Route>
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
