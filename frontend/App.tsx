import { useCallback, useEffect, useState, createContext, useContext } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { useScrollToTopOnNavigate } from "@/lib/useScrollToTopOnNavigate";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import Layout from "./components/Layout";
import Dashboard from "./pages/Dashboard";
import People from "./pages/People";
import DriverPathwayPage from "./pages/DriverPathwayPage";
import ProfileDetail from "./pages/ProfileDetail";
import UnifiedCalendar from "./pages/WatchCalendar";
import Tasks from "./pages/Tasks";
import Targets from "./pages/Targets";
import Hydrants from "./pages/Hydrants";
import Contacts from "./pages/Contacts";
import Links from "./pages/Links";
import Guides from "./pages/Guides";
import References from "./pages/References";
import Policies from "./pages/Policies";
import Requests from "./pages/Requests";
import Reports from "./pages/Reports";
import QuarterlyReport from "./pages/QuarterlyReport";
import QuarterlyReportPrint from "./pages/QuarterlyReportPrint";
import AdminPanel from "./pages/AdminPanel";
import Settings from "./pages/Settings";
import EquipmentChecks from "./pages/EquipmentChecks";
import StaffPortal from "./pages/StaffPortal";
import CrewCommanderHome from "./pages/CrewCommanderHome";
import HandoverPage from "./pages/Handover";
import { LibraryIndex } from "./components/library/LibraryTabs";
import TrainingPage from "./pages/Training";
import OvertimePage from "./pages/Overtime";
import AssistantPage from "./pages/Assistant";
import Bulletins from "./pages/Bulletins";
import SignIn from "./pages/SignIn";
import SignUp from "./pages/SignUp";
import ResetPassword from "./pages/ResetPassword";
import { applyTheme, getStoredTheme } from "./lib/theme";
import { backendClient } from "./lib/backend";
import { FeatureFlagProvider } from "./lib/feature-flags";
import { ConfirmProvider } from "./components/ConfirmBox";
import { CantReach, Starting } from "./components/Starting";
import { NoSuchPage } from "./components/NoSuchPage";
import { saidSignedOut } from "./lib/signedOut";
import { forgetSheets } from "./lib/keptSheet";
import { noAnswer } from "./lib/loads";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5,
      // Once more if nothing came back. A "no" is an answer.
      retry: (failures, error) => failures < 1 && noAnswer(error),
      // With no signal, ask and be refused rather than wait: a page that's
      // waiting can't be told from one with nothing on it (lib/loads.ts).
      // What had loaded stays, and it's asked for again once there's signal.
      networkMode: "always",
      refetchOnReconnect: true,
    },
  },
});

interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: string;
  is_admin: boolean;
  watch_unit?: string; // e.g. "Red" | "White" | "Green" | "Blue" | "Amber"
}

interface AuthContextType {
  user: AuthUser | null;
  isLoaded: boolean;
  isSignedIn: boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  isLoaded: false,
  isSignedIn: false,
  signOut: async () => {},
});

export const useAuth = () => useContext(AuthContext);

function App() {
  console.log("App rendering");
  useEffect(() => {
    const themeData = getStoredTheme();
    applyTheme(themeData.mode, themeData.customColors);
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppInner />
      </BrowserRouter>
      <Toaster />
    </QueryClientProvider>
  );
}

function AppInner() {
  const [authState, setAuthState] = useState<{
    user: AuthUser | null;
    isLoaded: boolean;
    /** The hub didn't answer, so there's no telling who this is yet. */
    noAnswer?: boolean;
  }>({
    user: null,
    isLoaded: false,
  });

  const checkAuth = useCallback(async () => {
    try {
      const result = await backendClient.user.get("me");
      setAuthState({
        user: {
          id: result.id,
          email: result.email,
          name: result.name,
          role: result.role,
          is_admin: result.is_admin ?? false,
          watch_unit: result.watch_unit ?? undefined,
        },
        isLoaded: true,
      });
      forgetSheets(result.id);
    } catch (error) {
      const signedOut = saidSignedOut(error);
      if (signedOut) forgetSheets();
      setAuthState({ user: null, isLoaded: true, noAnswer: !signedOut });
    }
  }, []);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  const signOut = async () => {
    await backendClient.localauth.signOut();
    localStorage.removeItem("auth_token");
    forgetSheets();
    setAuthState({ user: null, isLoaded: true });
    window.location.href = "/sign-in";
  };

  const isSignedIn = !!authState.user;

  if (!authState.isLoaded) return <Starting />;
  if (authState.noAnswer) return <CantReach signedIn={!!localStorage.getItem("auth_token")} onRetry={checkAuth} />;

  return (
    <AuthContext.Provider
      value={{
        user: authState.user,
        isLoaded: authState.isLoaded,
        isSignedIn,
        signOut,
      }}
    >
      <FeatureFlagProvider>
        <ConfirmProvider>
          <AppRoutes />
        </ConfirmProvider>
      </FeatureFlagProvider>
    </AuthContext.Provider>
  );
}

function AppRoutes() {
  const { isSignedIn, user } = useAuth();
  useScrollToTopOnNavigate();

  if (!isSignedIn) {
    return (
      <Routes>
        <Route path="/sign-in" element={<SignIn />} />
        <Route path="/sign-up" element={<SignUp />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="*" element={<Navigate to="/sign-in" replace />} />
      </Routes>
    );
  }

  const role = user?.role;

  return (
    <Routes>
      <Route path="/sign-in" element={<Navigate to="/" replace />} />
      <Route path="/sign-up" element={<Navigate to="/" replace />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route element={<Layout />}>
        <Route
          path="/"
          element={
            role === "WC" ? (
              <Dashboard />
            ) : role === "CC" ? (
              <CrewCommanderHome />
            ) : (
              <StaffPortal />
            )
          }
        />
        <Route path="/people" element={<People />} />
        <Route path="/people/driver-pathway" element={<DriverPathwayPage />} />
        <Route path="/people/:userId" element={<ProfileDetail />} />
        <Route path="/profile" element={<ProfileDetail />} />
        <Route path="/calendar" element={<UnifiedCalendar />} />
        <Route path="/calendar/watch" element={<Navigate to="/calendar" replace />} />
        <Route path="/calendar/personal" element={<Navigate to="/calendar" replace />} />
        <Route path="/tasks" element={<Tasks />} />
        <Route path="/equipment" element={<EquipmentChecks />} />
        <Route path="/targets" element={<Targets />} />
        <Route path="/hydrants" element={<Hydrants />} />
        <Route path="/contacts" element={<Contacts />} />
        <Route path="/links" element={<Links />} />
        <Route path="/guides" element={<Guides />} />
        <Route path="/guides/:guideId" element={<Guides />} />
        <Route path="/references" element={<References />} />
        <Route path="/requests" element={<Requests />} />
        <Route path="/policies" element={<Policies />} />
        {/* Q&A is a stub (fakes RAG responses). Route hidden until real
            vector-based search is wired up — see policy/ask.ts for the TODO.
            Leaving the component / route file in the repo so the work is a
            straight resume when an OpenAI key is provisioned. */}
        <Route path="/policies/qa" element={<Navigate to="/policies" replace />} />
        {/* Resources was one link — it's now on Docs. */}
        <Route path="/resources" element={<Navigate to="/policies" replace />} />
        <Route path="/bulletins" element={<Bulletins />} />
        <Route path="/handover" element={<HandoverPage />} />
        {/* The detachment rota is the Rotas tab on Crewing (it was built twice). */}
        <Route path="/detachments" element={<Navigate to="/handover?tab=detachments" replace />} />
        <Route path="/library" element={<LibraryIndex />} />
        <Route path="/training" element={<TrainingPage />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/reports/quarterly/:id" element={<QuarterlyReport />} />
        <Route path="/admin" element={
          (role === "WC" || role === "CC" || user?.is_admin) ? <AdminPanel /> : <Navigate to="/" replace />
        } />
        {/* The watch's overtime for a month — WC, CC and the admin only. */}
        <Route path="/overtime" element={
          (role === "WC" || role === "CC" || user?.is_admin) ? <OvertimePage /> : <Navigate to="/" replace />
        } />
        {/* The Station Assistant — WC, CC and the admin only (the server checks too). */}
        <Route path="/assistant" element={
          (role === "WC" || role === "CC" || user?.is_admin) ? <AssistantPage /> : <Navigate to="/" replace />
        } />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<NoSuchPage />} />
      </Route>
      {/* Print view — outside Layout so it renders clean with no sidebar */}
      <Route path="/reports/quarterly/:id/print" element={<QuarterlyReportPrint />} />
    </Routes>
  );
}

export default App;
