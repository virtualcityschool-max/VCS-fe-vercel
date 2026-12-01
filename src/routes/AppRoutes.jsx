import React, { Suspense } from "react";
import { Routes, Route, Navigate, Outlet, Link } from "react-router-dom";
import { useSelector, useDispatch } from "react-redux";
import { setAuthModal } from "../store/slices/uiSlice";
import { LoadingSpinner } from "../components/ui";
import ImpersonationBanner from "../components/common/ImpersonationBanner";
import { isImpersonating, restoreAdminSession } from "../utils/impersonate";

// Public pages load eagerly - anonymous visitors and prerendering hit these directly.
import PublicHome from "../pages/public/PublicHome";
import {
  Marketplace, CourseDetails, Blogs, BlogDetails, TeachersDirectory, TeacherProfile, PrivacyPolicy,
  TermsAndConditions, AboutPage, OnlineSchoolHub, CountryLandingPage, ExamDatesPage, ExamTimetablePage, SubjectGuidePage,
  SubjectGuidesIndex, OnlineOLevelPage, OnlineALevelPage, PrivateCandidatePage, DownloadAppPage, PlayArea, PersonalityTest, SixteenPersonalities, WorkplaceAssessment, StarSigns, MemoryChallenge, BrainTeasers, SmartRevision, SmartNotes, LearningDomains, SmartLearning, CareerInterests, EQSelfCheck, ReasoningTest, AptitudePractice, ScholarshipsPage, CompareEducationSystemsPage,
} from "./publicPages";

// Authenticated dashboards are code-split so public visitors never download them.
const StudentLayout = React.lazy(() => import("../pages/student/StudentLayout"));
const StudentPortal = React.lazy(() => import("../pages/student/StudentPortal"));
const StudentClasses = React.lazy(() => import("../pages/student/StudentClasses"));
const StudentAssignments = React.lazy(() => import("../pages/student/StudentAssignments"));
const StudentAssignmentDetails = React.lazy(() => import("../pages/student/StudentAssignmentDetails"));
const StudentAssessments = React.lazy(() => import("../pages/student/StudentAssessments"));
const StudentQuizDetail = React.lazy(() => import("../pages/student/StudentQuizDetail"));
const StudentAttendance = React.lazy(() => import("../pages/student/StudentAttendance"));
const StudentEvaluationPage = React.lazy(() => import("../pages/student/StudentEvaluationPage"));
const StudentTutors = React.lazy(() => import("../pages/student/StudentTutors"));

const TeacherLayout = React.lazy(() => import("../pages/teacher/TeacherLayout"));
const TeacherPortal = React.lazy(() => import("../pages/teacher/TeacherPortal"));
const TeacherClasses = React.lazy(() => import("../pages/teacher/TeacherClasses"));
const TeacherCourseDetailPage = React.lazy(() => import("../pages/teacher/TeacherCourseDetailPage"));
const TeacherAttendance = React.lazy(() => import("../pages/teacher/TeacherAttendance"));
const TeacherGrading = React.lazy(() => import("../pages/teacher/TeacherGrading"));
const TeacherAssessments = React.lazy(() => import("../pages/teacher/TeacherAssessments"));
const TeacherSubmissions = React.lazy(() => import("../pages/teacher/TeacherSubmissions"));
const TeacherAssignmentMarking = React.lazy(() => import("../pages/teacher/TeacherAssignmentMarking"));
const TeacherSessionCalendar = React.lazy(() => import("../pages/teacher/TeacherSessionCalendar"));
const TeacherInternalStudentProfile = React.lazy(() => import("../pages/teacher/TeacherInternalStudentProfile"));
const TeacherEvaluationPage = React.lazy(() => import("../pages/teacher/TeacherEvaluationPage"));
const TeacherHireLeads = React.lazy(() => import("../pages/teacher/TeacherHireLeads"));
const TeacherAvailabilityPage = React.lazy(() => import("../pages/teacher/TeacherAvailabilityPage"));
// VCS Mock Exams: student, teacher and admin menus link here ("Mock Exams", "Mocks Admin").
const TeacherMockMarking = React.lazy(() => import("../pages/teacher/TeacherMockMarking"));
const TeacherMockScript = React.lazy(() => import("../pages/teacher/TeacherMockScript"));
const TeacherPaperReview = React.lazy(() => import("../pages/teacher/TeacherPaperReview"));
const StudentMocks = React.lazy(() => import("../pages/student/StudentMocks"));

const ClassroomPage = React.lazy(() => import("../pages/ClassroomPage"));
const AdminV2Layout = React.lazy(() => import("../admin-v2/AdminV2Layout"));
const v2 = (file, name) => React.lazy(() => import(`../admin-v2/views/${file}.tsx`).then((m) => ({ default: m[name] })));
const V2 = {
  Dashboard: v2("DashboardView", "DashboardView"),
  Approvals: v2("ApprovalsView", "ApprovalsView"),
  UsersByRole: v2("UsersByRole", "UsersByRole"),
  Enrollments: v2("StudentEnrollmentsView", "StudentEnrollmentsView"),
  Subjects: v2("SubjectsView", "SubjectsView"),
  Allocations: v2("TeacherAllocationsView", "TeacherAllocationsView"),
  Timetable: v2("TimetableView", "TimetableView"),
  LiveClasses: v2("LiveClassesView", "LiveClassesView"),
  StaffMeetings: v2("PTMMeetingsView", "PTMMeetingsView"),
  Attendance: v2("AttendanceView", "AttendanceView"),
  Evaluations: v2("EvaluationsView", "EvaluationsView"),
  Assessments: v2("AssessmentsView", "AssessmentsView"),
  Subscriptions: v2("SubscriptionsView", "SubscriptionsView"),
  Referrals: v2("ReferralsView", "ReferralsView"),
  Blogs: v2("BlogsView", "BlogsView"),
  Vlogs: v2("VlogsView", "VlogsView"),
  Testimonials: v2("TestimonialsView", "TestimonialsView"),
  Levels: v2("LevelsView", "LevelsView"),
  About: v2("AboutPageView", "AboutPageView"),
  Settings: v2("PlatformSettingsView", "PlatformSettingsView"),
};
const AdminCourseDetailPage = React.lazy(() => import("../pages/admin/AdminCourseDetailPage"));
const AdminSessionsPage = React.lazy(() => import("../pages/admin/AdminSessionsPage"));
const AdminMocks = React.lazy(() => import("../pages/admin/AdminMocks"));
const UserDetailsPage = React.lazy(() => import("../pages/admin/UserDetailsPage"));
const AdminTeacherPlannerPage = React.lazy(() => import("../pages/admin/AdminTeacherPlannerPage"));
const AdminBlogEditorPage = React.lazy(() => import("../pages/admin/AdminBlogEditorPage"));

const ProfilePage = React.lazy(() => import("../pages/profile/ProfilePage"));

const ParentLayout = React.lazy(() => import("../pages/parent/ParentLayout"));
const ParentPortal = React.lazy(() => import("../pages/parent/ParentPortal"));
const ParentAttendance = React.lazy(() => import("../pages/parent/ParentAttendance"));
const ParentEvaluationPage = React.lazy(() => import("../pages/parent/ParentEvaluationPage"));
const ParentChildDetails = React.lazy(() => import("../pages/parent/ParentChildDetails"));

// Protected Route Component with Role-Based Access Control
const ProtectedRoute = ({ allowedRoles = [] }) => {
  const { isLoggedIn, isInitialized, role } = useSelector(
    (state) => state.auth,
  );

  if (!isInitialized) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="text-center">
          <div className="w-16 h-16 bg-blue-600/20 rounded-full flex items-center justify-center mx-auto mb-4">
            <i className="fas fa-spinner text-blue-500 text-2xl animate-spin"></i>
          </div>
          <p className="text-white text-lg">Initializing...</p>
        </div>
      </div>
    );
  }

  if (!isLoggedIn) {
    if (allowedRoles.length === 1 && allowedRoles[0] === "admin") {
      return <Navigate to="/?adminLogin=true" replace />;
    }
    return <Navigate to="/" replace />;
  }

  if (allowedRoles.length > 0 && !allowedRoles.includes(role)) {
    const roleRedirects = {
      student: "/student",
      teacher: "/teacher",
      parent: "/parent",
      admin: "/admin/overview",
    };
    return <Navigate to={roleRedirects[role] || "/"} replace />;
  }

  return <Outlet />;
};

// Gate for /admin routes: keeps URL at /admin, opens admin login modal once if not logged in
const AdminAuthGate = () => {
  const { isLoggedIn, isInitialized, role } = useSelector((state) => state.auth);
  const dispatch = useDispatch();
  const hasOpenedRef = React.useRef(false);

  const restoringAdmin = typeof window !== "undefined" && !!localStorage.getItem("vcs_impersonator_backup");

  React.useEffect(() => {
    if (restoringAdmin) return;
    if (isInitialized && !isLoggedIn && !hasOpenedRef.current) {
      hasOpenedRef.current = true;
      dispatch(setAuthModal({ type: "login", adminMode: true }));
    }
  }, [restoringAdmin, isInitialized, isLoggedIn, dispatch]);

  // If entering /admin while an impersonation session was active, immediately restore the admin session!
  if (restoringAdmin) {
    restoreAdminSession();
    window.location.reload();
    return null;
  }

  if (!isInitialized) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="text-center">
          <div className="w-16 h-16 bg-blue-600/20 rounded-full flex items-center justify-center mx-auto mb-4">
            <i className="fas fa-spinner text-blue-500 text-2xl animate-spin"></i>
          </div>
          <p className="text-white text-lg">Initializing...</p>
        </div>
      </div>
    );
  }

  if (!isLoggedIn) {
    return <PublicHome />;
  }

  if (role !== "admin") {
    const roleRedirects = { student: "/student", teacher: "/teacher", parent: "/parent" };
    return <Navigate to={roleRedirects[role] || "/"} replace />;
  }

  return <Outlet />;
};

// The class link works for logged-out visitors too: they see a "log in to
// join" screen, and after logging in they come straight back to the class.
const ClassroomGate = () => {
  const { isLoggedIn, isInitialized, role } = useSelector((state) => state.auth);
  const dispatch = useDispatch();
  if (!isInitialized) return <LoadingSpinner />;
  // An admin "logged in as" a student or teacher must not join as them
  // (it would record their attendance). The server refuses too.
  if (isLoggedIn && isImpersonating()) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center px-4">
        <div className="w-full max-w-xl rounded-2xl border border-amber-400/30 bg-slate-900/80 p-6 sm:p-8 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-amber-500/15 text-amber-300">
            <i className="fas fa-user-secret text-2xl" aria-hidden="true" />
          </div>
          <h1 className="text-2xl md:text-3xl font-semibold text-white">You are logged in as another user</h1>
          <p className="mt-3 text-base text-slate-200">
            Class links don't open while you are viewing as a student or teacher, so their attendance isn't changed.
          </p>
          <button
            type="button"
            onClick={() => restoreAdminSession(window.location.pathname)}
            className="mt-6 h-11 px-6 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-base font-semibold"
          >
            Back to my admin account
          </button>
        </div>
      </div>
    );
  }
  if (isLoggedIn && ["student", "teacher", "admin"].includes(role)) return <ClassroomPage />;
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center px-4">
      <div className="w-full max-w-lg rounded-2xl border border-white/10 bg-slate-900/80 p-6 sm:p-8 text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-indigo-500/15 text-indigo-300">
          <i className="fas fa-video text-2xl" aria-hidden="true" />
        </div>
        <h1 className="text-2xl font-semibold text-white">
          {isLoggedIn ? "This class is for its teacher and students" : "Log in to join your class"}
        </h1>
        <p className="mt-3 text-base text-slate-200">
          {isLoggedIn
            ? "Parents can follow attendance from the parent dashboard."
            : "Use your Virtual City School account. You'll come straight back to the class."}
        </p>
        {!isLoggedIn && (
          <button
            type="button"
            onClick={() => dispatch(setAuthModal({ type: "login" }))}
            className="mt-6 h-11 px-6 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-base font-semibold"
          >
            Log in
          </button>
        )}
        {!isLoggedIn && (
          <p className="mt-4 text-sm text-slate-300">
            School staff:{" "}
            <button
              type="button"
              onClick={() => dispatch(setAuthModal({ type: "login", adminMode: true }))}
              className="font-semibold text-indigo-300 hover:text-indigo-200 underline underline-offset-2"
            >
              staff login
            </button>
          </p>
        )}
        {isLoggedIn && (
          <Link
            to="/parent"
            className="mt-6 inline-flex h-11 items-center px-6 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-base font-semibold"
          >
            Go to parent dashboard
          </Link>
        )}
      </div>
    </div>
  );
};

// Application route table
const AppRoutes = () => {
  // One value per selector, so unrelated auth changes don't re-run the routes.
  const isLoggedIn = useSelector((state) => state.auth.isLoggedIn);
  const role = useSelector((state) => state.auth.role);

  return (
    <>
      <ImpersonationBanner />
      <Suspense fallback={<LoadingSpinner />}>
        <Routes>
      {/* Public Routes */}
      <Route
        path="/"
        element={
          isLoggedIn ? (
            <Navigate
              to={
                role === "student"
                  ? "/student"
                  : role === "teacher"
                    ? "/teacher"
                    : role === "admin"
                      ? "/admin/overview"
                      : role === "parent"
                        ? "/parent"
                        : "/"
              }
              replace
            />
          ) : (
            <PublicHome />
          )
        }
      />
      {/* Referral entry point - AuthModals auto-opens the register form here
          and captures the ?ref=CODE query param. */}
      <Route
        path="/signup"
        element={isLoggedIn ? <Navigate to="/" replace /> : <PublicHome />}
      />
      <Route path="/courses" element={<Marketplace />} />
      <Route path="/courses/:courseId" element={<CourseDetails />} />
      <Route path="/blogs" element={<Blogs />} />
      <Route path="/blogs/:slug" element={<BlogDetails />} />
      <Route path="/teachers" element={<TeachersDirectory />} />
      <Route path="/teachers/:id" element={<TeacherProfile />} />
      <Route path="/privacy-policy" element={<PrivacyPolicy />} />
      <Route path="/terms" element={<TermsAndConditions />} />
      <Route path="/about" element={<AboutPage />} />
      <Route path="/online-school" element={<OnlineSchoolHub />} />
      <Route path="/online-school/:countrySlug" element={<CountryLandingPage />} />
      <Route path="/exam-dates" element={<ExamDatesPage />} />
      <Route path="/exam-dates/june-2027/:zone" element={<ExamTimetablePage />} />
      <Route path="/online-o-level" element={<OnlineOLevelPage />} />
      <Route path="/online-a-level" element={<OnlineALevelPage />} />
      <Route path="/private-candidate" element={<PrivateCandidatePage />} />
      <Route path="/app" element={<DownloadAppPage />} />
      <Route path="/download" element={<Navigate to="/app" replace />} />
      <Route path="/subjects" element={<SubjectGuidesIndex />} />
      <Route path="/subjects/:slug" element={<SubjectGuidePage />} />
      <Route path="/scholarships" element={<ScholarshipsPage />} />
      <Route path="/compare-education-systems" element={<CompareEducationSystemsPage />} />
      <Route path="/mind-lab" element={<PlayArea />} />
      <Route path="/mind-lab/personality-test" element={<PersonalityTest />} />
      <Route path="/mind-lab/16-personalities" element={<SixteenPersonalities />} />
      <Route path="/mind-lab/workplace-assessment" element={<WorkplaceAssessment />} />
      <Route path="/mind-lab/star-signs" element={<StarSigns />} />
      <Route path="/mind-lab/memory-challenge" element={<MemoryChallenge />} />
      <Route path="/mind-lab/brain-teasers" element={<BrainTeasers />} />
      <Route path="/mind-lab/smart-revision" element={<SmartRevision />} />
      <Route path="/mind-lab/smart-notes" element={<SmartNotes />} />
      <Route path="/mind-lab/learning-domains" element={<LearningDomains />} />
      <Route path="/mind-lab/smart-learning" element={<SmartLearning />} />
      <Route path="/mind-lab/career-interests" element={<CareerInterests />} />
      <Route path="/mind-lab/eq-check" element={<EQSelfCheck />} />
      <Route path="/mind-lab/reasoning-test" element={<ReasoningTest />} />
      <Route path="/mind-lab/aptitude-practice" element={<AptitudePractice />} />

      {/* In-portal video classroom (JaaS): teacher, admins and the class's students */}
      <Route path="/classroom/:id" element={<ClassroomGate />} />

      {/* Student-Only Routes */}
      <Route element={<ProtectedRoute allowedRoles={["student"]} />}>
        <Route path="/student" element={<StudentLayout />}>
          <Route index element={<StudentPortal />} />
          <Route path="classes" element={<StudentClasses />} />
          <Route path="assessments" element={<StudentAssessments />} />
          <Route path="assignments" element={<StudentAssignments />} />
          <Route path="assignments/:id" element={<StudentAssignmentDetails />} />
          <Route path="quizzes/:id" element={<StudentQuizDetail />} />
          {/* <Route path="exams/:id"  element={<StudentExamDetail />} /> */}
          <Route path="attendance" element={<StudentAttendance />} />
          <Route path="evaluations" element={<StudentEvaluationPage />} />
          <Route path="tutors" element={<StudentTutors />} />
          <Route path="mocks" element={<StudentMocks />} />
        </Route>
      </Route>

      {/* Teacher-Only Routes */}
      <Route element={<ProtectedRoute allowedRoles={["teacher"]} />}>
        <Route path="/teacher" element={<TeacherLayout />}>
          <Route index element={<TeacherPortal />} />
          <Route path="classes" element={<TeacherClasses />} />
          <Route path="attendance" element={<TeacherAttendance />} />
          <Route path="assessments" element={<Navigate to="/teacher?tab=assignments_quizzes" replace />} />
          <Route path="grading" element={<TeacherGrading />} />
          <Route path="sessions" element={<TeacherSessionCalendar />} />
          <Route path="submissions" element={<TeacherSubmissions />} />
          <Route path="assignments/:assignmentId/mark" element={<TeacherAssignmentMarking />} />
          <Route path="evaluations" element={<TeacherEvaluationPage />} />
          <Route path="hire-leads" element={<TeacherHireLeads />} />
          <Route path="availability" element={<TeacherAvailabilityPage />} />
          <Route path="mocks" element={<TeacherMockMarking />} />
          <Route path="mocks/review/:reviewId" element={<TeacherPaperReview />} />
          <Route path="mocks/:jobId" element={<TeacherMockScript />} />
        </Route>
        <Route
          path="/student/:id"
          element={<TeacherInternalStudentProfile />}
        />
        <Route path="/teacher/courses/:courseId" element={<TeacherCourseDetailPage />} />
      </Route>

      {/* Parent-Only Routes */}
      <Route element={<ProtectedRoute allowedRoles={["parent"]} />}>
        <Route path="/parent" element={<ParentLayout />}>
          <Route index element={<ParentPortal />} />
          <Route path="attendance" element={<ParentAttendance />} />
          <Route path="evaluations" element={<ParentEvaluationPage />} />
          <Route path="child/:childId" element={<ParentChildDetails />} />
        </Route>
      </Route>

      {/* Admin-Only Routes */}
      <Route element={<AdminAuthGate />}>
        {/* Admin area: the AI Studio redesign on real data. The classic pages
            stay reachable for the full class planner and detail screens. */}
        <Route path="/admin" element={<AdminV2Layout />}>
          <Route index element={<Navigate to="/admin/overview" replace />} />
          <Route path="overview" element={<V2.Dashboard />} />
          <Route path="approvals" element={<V2.Approvals />} />
          <Route path="users" element={<V2.UsersByRole />} />
          <Route path="enrollments" element={<V2.Enrollments />} />
          <Route path="courses" element={<V2.Subjects />} />
          <Route path="teacher-allocations" element={<V2.Allocations />} />
          <Route path="sessions" element={<V2.Timetable />} />
          <Route path="live-classes" element={<V2.LiveClasses />} />
          <Route path="staff-meetings" element={<V2.StaffMeetings />} />
          <Route path="teacher-planner" element={<Navigate to="/admin/staff-meetings" replace />} />
          <Route path="attendance" element={<V2.Attendance />} />
          <Route path="evaluations" element={<V2.Evaluations />} />
          <Route path="assessments" element={<V2.Assessments />} />
          <Route path="subscriptions" element={<V2.Subscriptions />} />
          <Route path="referrals" element={<V2.Referrals />} />
          <Route path="blogs" element={<V2.Blogs />} />
          <Route path="vlogs" element={<V2.Vlogs />} />
          <Route path="testimonials" element={<V2.Testimonials />} />
          <Route path="course-levels" element={<V2.Levels />} />
          <Route path="about" element={<V2.About />} />
          <Route path="settings" element={<V2.Settings />} />
          <Route path="mocks" element={<AdminMocks />} />
          <Route path="sessions/plan" element={<AdminSessionsPage />} />
          <Route path="staff-meetings/plan" element={<AdminTeacherPlannerPage />} />
          <Route path="teacher-planner/plan" element={<Navigate to="/admin/staff-meetings/plan" replace />} />
          <Route path="users/:id" element={<UserDetailsPage />} />
          <Route path="courses/:courseId" element={<AdminCourseDetailPage />} />
          <Route path="blogs/new" element={<AdminBlogEditorPage />} />
          <Route path="blogs/:slug/edit" element={<AdminBlogEditorPage />} />
        </Route>
      </Route>

      {/* Profile - all authenticated roles */}
      <Route element={<ProtectedRoute allowedRoles={["student", "teacher", "admin", "parent"]} />}>
        <Route path="/profile" element={<ProfilePage />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </Suspense>
  </>
  );
};

export default AppRoutes;
