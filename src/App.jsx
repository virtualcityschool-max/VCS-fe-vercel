import React, { useState, useEffect } from "react";
import { BrowserRouter, useLocation } from "react-router-dom";
import { ToastContainer } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import { useSelector, useDispatch } from "react-redux";
import { initializeAuth, logoutUser } from "./store/slices/authSlice";
import { fetchPlatformSettings } from "./store/slices/platformSettingsSlice";
import { toastManager } from "./utils/toastManager";

// Components
// Straight from their files: the "./components" index also pulls in parent-area code.
import Navbar from "./components/layout/Navbar";
import Footer from "./components/ui/Footer";
import ScrollToTop from "./components/common/ScrollToTop";
import { OptionalPart, lazyRetry } from "./components/common/OptionalPart";
// Loaded on demand (home page speed): the sign-in/sign-up modals and the
// portal sidebar aren't needed to show a public page.
const AuthModals = lazyRetry(() => import("./components/forms/AuthModals"));
const Sidebar = lazyRetry(() => import("./components/layout/Sidebar"));

// Routes
import AppRoutes from "./routes/AppRoutes";
// Signed-in visitors only: loaded on demand so public pages don't download it.
const CompleteProfileGate = lazyRetry(() => import("./components/common/CompleteProfileGate"));
import { useOutsideCloseModals } from "./hooks/useOutsideCloseModals";
import { isImpersonating, restoreAdminSession } from "./utils/impersonate";
import { applyTheme } from "./utils/theme";
import { waLink, WA_GENERAL } from "./utils/whatsapp";

// The page and the footer don't re-run when the shell above them updates, and
// the footer is its own Suspense part. So when the app adopts a pre-built page
// (hydrateRoot in main.jsx), React takes them over in small slices that never
// block the phone, instead of all at once (PageSpeed "Total Blocking Time").
const PageArea = React.memo(function PageArea() {
  return <main className="relative"><AppRoutes /></main>;
});
const LateFooter = React.memo(function LateFooter() {
  return <React.Suspense fallback={null}><Footer /></React.Suspense>;
});

// Inner app - inside BrowserRouter so useLocation works
// Admin-only slices load with the admin area; until then there is nothing pending.
const NO_LIST = {};

const AppInner = () => {
  // One value per selector: reading the whole auth object re-ran this on every
  // auth change (e.g. the start-up check), which made React adopt the whole
  // pre-built page in one long block instead of in small slices.
  const isLoggedIn = useSelector((state) => state.auth.isLoggedIn);
  const role = useSelector((state) => state.auth.role);
  const { pendingApprovals, pendingEnrollments } = useSelector((state) => state.approvals || NO_LIST);
  const { pendingChildLinks } = useSelector((state) => state.childLinks || NO_LIST);
  const pendingHireCount = useSelector((state) =>
    (state.hire?.adminRequests || []).filter((r) => r.status === "pending").length
  );
  const pendingFreeAccessCount = useSelector((state) =>
    (state.freeAccess?.requests || []).filter((r) => r.status === "pending").length
  );
  const location = useLocation();
  // The login/sign-up popup is only downloaded once it is needed: opened, or
  // asked for by the address (/signup, ?ref=, ?adminLogin=). Then it stays.
  const authModalType = useSelector((state) => state.ui?.authModal?.type);
  const wantsAuth = Boolean(authModalType) || location.pathname === "/signup" || /[?&](ref|adminLogin)=/.test(location.search);
  const [authMounted, setAuthMounted] = useState(wantsAuth);
  if (wantsAuth && !authMounted) setAuthMounted(true);
  // One global handler so clicking the dim backdrop closes any modal.
  useOutsideCloseModals();

  // Safety check: Never allow /admin pages to run under an impersonated user session.
  // If an admin navigates to or opens any /admin URL while an impersonation session was running,
  // automatically restore the admin credentials immediately.
  useEffect(() => {
    if (location.pathname.startsWith("/admin") && isImpersonating()) {
      restoreAdminSession();
      window.location.reload();
    }
  }, [location.pathname]);

  // Day/night mode: re-check on every page change and login change, and
  // follow the device setting live when the visitor hasn't chosen.
  useEffect(() => {
    applyTheme(location.pathname);
  }, [location.pathname, isLoggedIn, role]);
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: light)");
    const onChange = () => applyTheme();
    mq?.addEventListener?.("change", onChange);
    return () => mq?.removeEventListener?.("change", onChange);
  }, []);

  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    try { return localStorage.getItem("sidebarCollapsed") === "true"; } catch { return false; }
  });

  const toggleSidebar = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      try { localStorage.setItem("sidebarCollapsed", String(next)); } catch { /* ignore */ }
      return next;
    });
  };

  const isAdminArea = location.pathname.startsWith("/admin");
  // The teacher portal (/teacher, /teacher/...), not the public tutor pages (/teachers...).
  const isTeacherArea = location.pathname === "/teacher" || location.pathname.startsWith("/teacher/");
  // The in-portal video classroom uses the whole screen: no menus or bubbles.
  const isClassroom = location.pathname.startsWith("/classroom/");
  const hasSidebar = isLoggedIn && !isAdminArea && !isClassroom && (role === "teacher" || role === "student" || role === "parent");

  // Close mobile sidebar on route change
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsSidebarOpen(false);
  }, [location.pathname]);

  // Compute active tab for admin sidebar highlight
  const getActiveTab = () => {
    const p = location.pathname;
    const search = location.search;
    if (p.includes("/admin/overview")) return "overview";
    if (p.includes("/admin/approvals")) return "approvals";
    if (p.includes("/admin/blogs")) return "blogs";
    if (p.includes("/admin/vlogs")) return "vlogs";
    if (p.includes("/admin/courses")) return "courses";
    if (p.includes("/admin/teacher-allocations")) return "teacher-allocations";
    if (p.includes("/admin/enrollments")) return "enrollments";
    if (p.includes("/admin/sessions")) return "sessions";
    if (p.includes("/admin/teacher-planner")) return "teacher-planner";
    if (p.includes("/admin/subscriptions")) return "subscriptions";
    if (p.includes("/admin/attendance")) return "attendance";
    if (p.includes("/admin/evaluations")) return "evaluations";
    if (p.includes("/admin/course-levels")) return "levels";
    if (p.includes("/admin/referrals")) return "referrals";
    if (p.includes("/admin/testimonials")) return "testimonials";
    if (p.includes("/admin/about")) return "about";
    if (p.includes("/admin/settings")) return "settings";
    if (p.includes("/admin/users")) {
      if (search.includes("role=teacher")) return "teachers";
      if (search.includes("role=student")) return "students";
      if (search.includes("role=parent")) return "parents";
      if (search.includes("role=admin")) return "admins";
      return null;
    }
    return null;
  };

  const totalPendingCount =
    (pendingApprovals?.length || 0) +
    (pendingChildLinks?.length || 0) +
    (pendingEnrollments?.length || 0) +
    pendingHireCount +
    pendingFreeAccessCount;

  // Every role keeps the public navbar too, so they can reach Courses/Tutors/
  // Blog/About without logging out. Its UserProfileDropdown already shows a
  // role label (Administrator/Tutor/Student/Guardian) next to the name, so
  // it's clear at a glance which dashboard is open.
  const showNavbar = !isAdminArea && !isTeacherArea && !isClassroom;

  return (
    <div className={`min-h-screen selection:bg-indigo-500/30 overflow-x-hidden ${isAdminArea ? "bg-[#0B1020]" : "bg-slate-950"}`}>
      {/* Unified sidebar for teacher / student / parent */}
      {hasSidebar && (
        <OptionalPart>
        <Sidebar
          role={role}
          isSidebarOpen={isSidebarOpen}
          onMobileClose={() => setIsSidebarOpen(false)}
          activeTab={getActiveTab()}
          pendingApprovalsCount={totalPendingCount}
          isCollapsed={isSidebarCollapsed}
          onToggleCollapse={toggleSidebar}
        />
        </OptionalPart>
      )}

      {/* Mobile overlay */}
      {hasSidebar && isSidebarOpen && (
        <div
          className="lg:hidden fixed inset-0 bg-black/50 z-[58]"
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {/* Content area - offset by sidebar width on desktop */}
      {/* The admin area draws its own sidebar (admin-v2), so no offset there. */}
      <div className={hasSidebar ? (isSidebarCollapsed ? "lg:ml-20" : "lg:ml-64") : ""} style={{ transition: "margin-left 0.3s ease" }}>
        {/* Navbar - public variant for everyone (it already swaps
            Login/Register for the profile dropdown once logged in).
            Logo is hidden when a sidebar is present - the sidebar already
            shows the logo, so this avoids showing it twice. */}
        {showNavbar && (
          <header className="relative z-50">
            <Navbar variant="public" hideLogo={hasSidebar} />
          </header>
        )}

        {/* Floating mobile hamburger (sidebar roles only). Above the top
            menu bar (z-50), which hid it for students and guardians. */}
        {hasSidebar && !isAdminArea && (
          <button
            type="button"
            aria-label="Open menu"
            className={`lg:hidden fixed top-1.5 left-3 z-[55] w-11 h-11 bg-slate-900 border border-slate-700 rounded-lg flex items-center justify-center text-slate-400 hover:text-white transition shadow-lg ${
              isSidebarOpen ? "hidden" : ""
            }`}
            onClick={() => setIsSidebarOpen(true)}
          >
            <i className="fas fa-bars text-sm"></i>
          </button>
        )}

        <PageArea />
        {showNavbar && <LateFooter />}

        {/* Floating WhatsApp support button */}
        {!isAdminArea && !isClassroom && (
        <a
          href={waLink(`${WA_GENERAL} I was looking at: https://virtualcityschool.com${location.pathname}`)}
          target="_blank"
          rel="noopener noreferrer"
          title="24/7 Support on WhatsApp"
          className="fixed bottom-6 right-6 z-[9998] group flex items-center gap-0 hover:gap-3 bg-emerald-500 hover:bg-emerald-400 text-white rounded-full shadow-[0_8px_30px_rgba(16,185,129,0.5)] hover:shadow-[0_8px_40px_rgba(16,185,129,0.7)] transition-all duration-300 overflow-hidden w-14 h-14 hover:w-44 hover:px-5"
        >
          <i className="fab fa-whatsapp text-2xl flex-shrink-0 mx-auto group-hover:mx-0 transition-all duration-300" />
          <span className="text-sm font-black tracking-wide whitespace-nowrap max-w-0 group-hover:max-w-xs opacity-0 group-hover:opacity-100 transition-all duration-300 overflow-hidden">
            24/7 Support
          </span>
        </a>
        )}

        {/* Global Overlays */}
        <section className="relative z-[9999]">
          {authMounted && <OptionalPart><AuthModals /></OptionalPart>}
          {/* Not over a class in progress: the profile form waits until they leave. */}
          {isLoggedIn && !isClassroom && <OptionalPart><CompleteProfileGate /></OptionalPart>}
          <ToastContainer
            position="top-right"
            autoClose={4000}
            hideProgressBar={true}
            newestOnTop
            closeOnClick
            draggable
            theme="dark"
            style={{ zIndex: 9999 }}
          />
        </section>
      </div>
    </div>
  );
};

const App = () => {
  const dispatch = useDispatch();
  const isInitialized = useSelector((state) => state.auth.isInitialized);

  React.useEffect(() => {
    if (!isInitialized) dispatch(initializeAuth());
  }, [dispatch, isInitialized]);

  // Fetch platform settings once on startup so form defaults are available
  React.useEffect(() => { dispatch(fetchPlatformSettings()); }, [dispatch]);

  React.useEffect(() => {
    const handleTokenRefreshed = (event) => {
      dispatch({ type: "auth/updateToken", payload: event.detail.token });
    };
    const handleAuthLogout = () => dispatch(logoutUser());
    const handleAuthExpired = (event) => {
      toastManager.error(
        event.detail?.message || "Your session has expired. Please log in again.",
      );
      setTimeout(() => {
        toastManager.clear();
        dispatch(logoutUser());
      }, 2000);
    };

    window.addEventListener("token-refreshed", handleTokenRefreshed);
    window.addEventListener("auth-logout", handleAuthLogout);
    window.addEventListener("auth-expired", handleAuthExpired);
    return () => {
      window.removeEventListener("token-refreshed", handleTokenRefreshed);
      window.removeEventListener("auth-logout", handleAuthLogout);
      window.removeEventListener("auth-expired", handleAuthExpired);
    };
  }, [dispatch]);

  return (
    <BrowserRouter>
      <ScrollToTop />
      <AppInner />
    </BrowserRouter>
  );
};

export default App;
