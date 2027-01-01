import { Suspense, lazy } from "react";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Routes, Route } from "react-router-dom";
import { appRouterForProtocol } from "@/lib/app-router";
import { AuthProvider } from "@/contexts/AuthContext";
import { SiteTools, SiteToolsProvider } from "@/components/site/SiteTools";
import { DialectsProvider } from "@/contexts/DialectsContext";
import { SitePreferencesProvider } from "@/contexts/SitePreferencesContext";
const Index = lazy(() => import("./pages/Index"));
const PrismV2 = lazy(() => import("./pages/PrismV2"));
const Cortex = lazy(() => import("./pages/Cortex"));
const SyntaxFree = lazy(() => import("./pages/SyntaxFree"));

const Launch = lazy(() => import("./pages/Launch"));
const IDEPage = lazy(() => import("./pages/IDE"));
const Dialects = lazy(() => import("./pages/Dialects"));
const Libraries = lazy(() => import("./pages/Libraries"));
const Extensions = lazy(() => import("./pages/Extensions"));
const Explore = lazy(() => import("./pages/Explore"));
const Donate = lazy(() => import("./pages/Donate"));
const MySdev = lazy(() => import("./pages/MySdev"));
const Auth = lazy(() => import("./pages/Auth"));
const Account = lazy(() => import("./pages/Account"));
const PublicProfile = lazy(() => import("./pages/PublicProfile"));
const Gist = lazy(() => import("./pages/Gist"));
const Docs = lazy(() => import("./pages/DocsReader"));
const SelfHostingGuide = lazy(() => import("./pages/SelfHostingGuide"));
const Privacy = lazy(() => import("./pages/Privacy"));
const Terms = lazy(() => import("./pages/Terms"));
const NotFound = lazy(() => import("./pages/NotFound"));
const Unsubscribe = lazy(() => import("./pages/Unsubscribe"));
const OAuthConsent = lazy(() => import("./pages/OAuthConsent"));
const CookieConsent = lazy(() => import("./components/site/CookieConsent").then((m) => ({ default: m.CookieConsent })));

const PageFallback = () => (
  <div className="min-h-screen flex items-center justify-center bg-background text-muted-foreground text-sm">
    Loading…
  </div>
);

const queryClient = new QueryClient();
const AppRouter = appRouterForProtocol(window.location.protocol);

const App = () => (
  <SitePreferencesProvider>
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <DialectsProvider>
        <TooltipProvider>
          <Sonner />
          <AppRouter>
          <SiteToolsProvider>
        <Suspense fallback={<PageFallback />}>
          <Routes>
            {/* sdev has launched — the site is fully public */}
            <Route path="/" element={<Index />} />
            {/* Legacy link target from the pre-launch site */}
            <Route path="/home" element={<Index />} />
            {/* Archived countdown landing */}
            <Route path="/launch" element={<Launch />} />

            <Route path="/auth" element={<Auth />} />
            <Route path="/.lovable/oauth/consent" element={<OAuthConsent />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/terms" element={<Terms />} />
            <Route path="/unsubscribe" element={<Unsubscribe />} />

            <Route path="/ide" element={<IDEPage />} />
            <Route path="/v2" element={<PrismV2 />} />
            <Route path="/cortex" element={<Cortex />} />
            <Route path="/syntax-free" element={<SyntaxFree />} />
            <Route path="/no-syntax" element={<SyntaxFree />} />
            <Route path="/dialects" element={<Dialects />} />
            <Route path="/libraries" element={<Libraries />} />
            <Route path="/extensions" element={<Extensions />} />
            <Route path="/explore" element={<Explore />} />
            <Route path="/donate" element={<Donate />} />
            <Route path="/my" element={<MySdev />} />
            <Route path="/account" element={<Account />} />
            <Route path="/u/:handle" element={<PublicProfile />} />
            <Route path="/g/:slug" element={<Gist />} />
            <Route path="/docs" element={<Docs />} />
            <Route path="/docs/self-hosting-design-guide" element={<SelfHostingGuide />} />
            <Route path="/docs/:section" element={<Docs />} />

            {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
            <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
          <Suspense fallback={null}>
            <CookieConsent />
          </Suspense>
          <SiteTools />
          </SiteToolsProvider>
        </AppRouter>
      </TooltipProvider>
    </DialectsProvider>
  </AuthProvider>
</QueryClientProvider>
  </SitePreferencesProvider>
);

export default App;
