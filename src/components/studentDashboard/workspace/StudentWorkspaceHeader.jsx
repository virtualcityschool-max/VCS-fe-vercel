import React, { useState, useEffect, useRef } from "react";
import { useSelector, useDispatch } from "react-redux";
import {
  selectStudent,
  selectNextSession,
  selectOverdueAssignments,
  selectAssignments,
  selectLiveSchedule,
  joinLiveSession,
} from "../../../store/slices/studentDashboardSlice";
import { profileUpdated } from "../../../store/slices/authSlice";
import { authService } from "../../../services/authService";
import { toastManager } from "../../../utils/toastManager";
import { TuitionPill } from "./Tuition";
import { getDisplayName } from "../../../utils/userDisplay";
import { getStorageUrl } from "../../../utils/storageUrl";
import { getTimezoneAbbr, formatTime } from "../../../utils/validation";
import { canStudentJoin, getSessionPhase, isSessionOver, STUDENT_EARLY_JOIN_MIN } from "../../../utils/helper/StartSession";
import { sizedImage } from "../../../utils/imageCdn";
import { classroomHref } from "../../../utils/openMeet";

const StudentWorkspaceHeader = ({ onResolveOverdue, onJoinNextClass: _onJoinNextClass, onOpenTimezone }) => {
  const dispatch = useDispatch();
  const student = useSelector(selectStudent);
  const authProfile = useSelector((s) => s.auth.profile);
  const nextSession = useSelector(selectNextSession);
  const overdueAssignments = useSelector(selectOverdueAssignments);
  const allAssignments = useSelector(selectAssignments);
  const liveSchedule = useSelector(selectLiveSchedule);

  const displayName = getDisplayName(student) || getDisplayName(authProfile) || "Scholar";
  const rollNo = authProfile?.student_profile?.roll_no;
  const gradeLevel = authProfile?.student_profile?.class_year || authProfile?.student_profile?.grade_level || "";

  // Avatar upload handling
  const avatarInputRef = useRef(null);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const avatarUrl = authProfile?.avatar ? getStorageUrl(authProfile.avatar) : null;
  const initials = displayName
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase() || "S";

  const handleAvatarUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toastManager.error("Picture size must be under 5MB");
      return;
    }
    const fd = new FormData();
    fd.append("avatar", file);
    setIsUploadingAvatar(true);
    try {
      await authService.updateProfile(fd);
      const fresh = await authService.getMe();
      dispatch(profileUpdated(fresh));
      toastManager.success("Profile photo updated successfully!");
    } catch (err) {
      toastManager.error(err?.message || "Failed to upload profile photo");
    } finally {
      setIsUploadingAvatar(false);
      if (avatarInputRef.current) avatarInputRef.current.value = "";
    }
  };

  // Timezone information with fallback to localStorage
  const storeTimezone = useSelector((s) => s.auth.profile?.timezone);
  const timezone = storeTimezone || (typeof window !== "undefined" ? localStorage.getItem("vcs_user_timezone") : null) || undefined;
  const timezoneAbbr = getTimezoneAbbr(timezone) || "LOCAL";
  const displayTz = timezone ? timezone.split("/").pop().replace(/_/g, " ") : "Auto-Detected";

  // Real live next session from Redux (no dummy fallbacks)
  const activeNextSession =
    (nextSession && !isSessionOver(nextSession) ? nextSession : null) ||
    (liveSchedule || []).find((s) => !isSessionOver(s)) ||
    null;

  // Countdown timer calculation
  const [minsRemaining, setMinsRemaining] = useState(null);

  useEffect(() => {
    if (!activeNextSession?.scheduled_at) {
      setMinsRemaining(null);
      return;
    }
    const calculateDiff = () => {
      const diff = Math.max(
        0,
        Math.floor((new Date(activeNextSession.scheduled_at) - new Date()) / 60000)
      );
      setMinsRemaining(diff);
    };
    calculateDiff();
    const interval = setInterval(calculateDiff, 30000);
    return () => clearInterval(interval);
  }, [activeNextSession]);

  const isJoinWindowOpen = Boolean(activeNextSession) && canStudentJoin(activeNextSession);
  const isNextLive = Boolean(activeNextSession) && getSessionPhase(activeNextSession) === "live";
  const unlockDate = activeNextSession?.scheduled_at
    ? new Date(new Date(activeNextSession.scheduled_at).getTime() - STUDENT_EARLY_JOIN_MIN * 60000)
    : null;
  const unlockTime = unlockDate ? formatTime(unlockDate.toISOString(), timezone) : "30m prior";

  const overdueCount = overdueAssignments?.count || 0;
  const pendingCount = (allAssignments || []).filter((a) => a.status === "pending").length;

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
      {/* 1. Welcome Card with Interactive Student Photo Space, Timezone & tuition badge */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 via-slate-900/90 to-indigo-950/40 border border-white/10 p-5 shadow-xl flex flex-col justify-between">
        <div className="absolute top-0 right-0 w-40 h-40 bg-indigo-500/10 rounded-full blur-2xl pointer-events-none" />

        <div className="flex items-start gap-4">
          {/* Student Profile Picture with Upload Camera Overlay */}
          <div className="relative shrink-0 group/avatar">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center shadow-xl shadow-indigo-500/20 overflow-hidden border-2 border-white/10">
              {avatarUrl ? (
                <img
                  src={sizedImage(avatarUrl, 128)}
                  alt={displayName}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-white text-xl font-black">{initials}</span>
              )}
            </div>

            <button
              type="button"
              onClick={() => !isUploadingAvatar && avatarInputRef.current?.click()}
              title="Click to add or change your student photo"
              className={`absolute inset-0 rounded-2xl flex flex-col items-center justify-center gap-0.5 transition-all ${
                isUploadingAvatar
                  ? "bg-black/80 opacity-100 cursor-wait"
                  : "bg-black/60 opacity-0 group-hover/avatar:opacity-100 cursor-pointer"
              }`}
            >
              {isUploadingAvatar ? (
                <i className="fas fa-spinner fa-spin text-white text-sm" />
              ) : (
                <>
                  <i className="fas fa-camera text-white text-xs" />
                  <span className="text-xs font-black uppercase tracking-wider text-white">
                    Photo
                  </span>
                </>
              )}
            </button>

            <input
              ref={avatarInputRef}
              type="file"
              accept=".jpg,.jpeg,.png,.webp"
              className="hidden"
              onChange={handleAvatarUpload}
            />
          </div>

          {/* Greeting, Timezone Switcher & Clean Financial Status Badge */}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 mb-0.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Student Workspace
              </span>
            </div>
            <h2 className="text-base lg:text-lg font-black text-white tracking-tight truncate">
              {displayName}
            </h2>
            {gradeLevel && (
              <p className="text-xs text-indigo-300/80 font-medium truncate">{gradeLevel}</p>
            )}

            {/* Timezone pill button & tuition status */}
            <div className="mt-2.5 flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={onOpenTimezone}
                title="Click to switch your timezone"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-indigo-600/20 border border-white/10 hover:border-indigo-500/40 text-slate-300 hover:text-white text-xs font-semibold transition cursor-pointer"
              >
                <i className="fas fa-globe text-indigo-400 text-xs" />
                <span>{displayTz}</span>
                <span className="text-indigo-400 font-bold">({timezoneAbbr})</span>
                <span className="text-slate-400 text-xs ml-0.5">Switch</span>
              </button>

            <TuitionPill />
            </div>
          </div>
        </div>

        {rollNo && (
          <div className="mt-4 pt-3 border-t border-white/5 flex items-center justify-between text-xs text-slate-400">
            <span>
              Roll: <strong className="text-slate-200">{rollNo}</strong>
            </span>
            <span className="px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 font-semibold text-xs">
              Active Learner • In Good Standing
            </span>
          </div>
        )}
      </div>

      {/* 2. WHAT IS MY NEXT CLASS? - Spotlight with 30-Minute Google Meet Join Window */}
      <div className="relative overflow-hidden rounded-2xl bg-slate-900/80 border border-white/10 p-5 shadow-xl flex flex-col justify-between group hover:border-indigo-500/30 transition-all">
        {activeNextSession ? (
          <>
            <div className="flex items-start gap-3.5">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                isJoinWindowOpen
                  ? "bg-emerald-500/20 border border-emerald-500/30 text-emerald-400"
                  : "bg-blue-500/15 border border-blue-500/20 text-blue-400"
              }`}>
                <i className={isJoinWindowOpen ? "fas fa-video animate-pulse" : "fas fa-clock text-base"} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className={`text-xs font-black uppercase tracking-widest ${
                    isJoinWindowOpen ? "text-emerald-400" : "text-slate-400"
                  }`}>
                    WHAT IS MY NEXT CLASS?
                  </span>
                  {isJoinWindowOpen && (
                    <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 text-xs font-black tracking-wider animate-pulse">
                      JOIN NOW
                    </span>
                  )}
                </div>

                <h3 className="text-base font-black text-white truncate mt-1">
                  {activeNextSession.course_title || "Cambridge Course"}
                </h3>
                <p className="text-xs text-indigo-200/90 truncate font-medium">
                  {activeNextSession.title || "Live Session"}
                </p>
                <p className="text-xs text-slate-400 truncate mt-0.5">
                  Tutor: <strong className="text-slate-200">{activeNextSession.instructor_name || activeNextSession.teacher_name || "Assigned Faculty"}</strong>
                </p>

                {activeNextSession.scheduled_at && (
                  <p className="text-xs text-slate-300 mt-1 font-mono flex items-center gap-1.5">
                    <i className="far fa-calendar text-indigo-400" />
                    Starts at {formatTime(activeNextSession.scheduled_at, timezone)} ({timezoneAbbr})
                  </p>
                )}
              </div>
            </div>

            {/* Join window (opens STUDENT_EARLY_JOIN_MIN before the start) */}
            {isJoinWindowOpen ? (
              <div className="mt-3 space-y-1">
                <a
                  href={classroomHref(activeNextSession.meeting_link || "https://meet.google.com")}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    // Record the join (attendance) while the link opens Meet in a new tab
                    const sId = activeNextSession.id || activeNextSession.session_id;
                    if (sId) dispatch(joinLiveSession(sId));
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition shadow-lg shadow-emerald-900/40 cursor-pointer"
                >
                  <i className="fas fa-video text-xs" />
                  <span>{isNextLive ? "Join Google Meet (Live now)" : `Join Google Meet (Starts in ${minsRemaining}m)`}</span>
                </a>
                <p className="text-xs text-emerald-400 text-center font-medium">
                  Classroom open! (Join window opens {STUDENT_EARLY_JOIN_MIN} mins before start)
                </p>
              </div>
            ) : (
              <div className="mt-3 p-2 rounded-xl bg-white/5 border border-white/10 text-xs text-slate-400 flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <i className="fas fa-lock text-indigo-400 text-xs" />
                  <span>Class opens {STUDENT_EARLY_JOIN_MIN} min before start</span>
                </div>
                <span className="font-mono text-indigo-300 text-xs font-bold">
                  Opens {unlockTime}
                </span>
              </div>
            )}
          </>
        ) : (
          <div className="h-full flex flex-col justify-between space-y-3">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-indigo-500/15 border border-indigo-500/20 text-indigo-400 flex items-center justify-center shrink-0">
                <i className="fas fa-calendar-check text-base" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-black uppercase tracking-widest text-slate-400">
                  WHAT IS MY NEXT CLASS?
                </div>
                <h3 className="text-base font-black text-white mt-1">
                  No Live Classes Today
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  You have no scheduled Google Meet lectures for today.
                </p>
              </div>
            </div>

            <div className="p-2 rounded-xl bg-white/5 border border-white/10 text-xs text-slate-400 flex items-center gap-2">
              <i className="fas fa-info-circle text-indigo-400 text-xs shrink-0" />
              <span>Class links unlock {STUDENT_EARLY_JOIN_MIN} min before the start time</span>
            </div>
          </div>
        )}
      </div>

      {/* 3. Action Required Alert Card (Keeps Pending Assignments) */}
      {overdueCount > 0 ? (
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-red-950/40 via-slate-900/90 to-slate-900 border border-red-500/30 p-5 shadow-xl flex flex-col justify-between">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-red-500/20 border border-red-500/30 flex items-center justify-center shrink-0 text-red-400">
              <i className="fas fa-exclamation-triangle text-base animate-pulse" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-black uppercase tracking-widest text-red-400">
                ACTION REQUIRED
              </div>
              <h3 className="text-base font-black text-white mt-0.5">
                {overdueCount} Assignment{overdueCount > 1 ? "s" : ""} Past Due
              </h3>
              <p className="text-xs text-slate-400">
                Resolve past deadlines to protect your grading standing.
              </p>
            </div>
          </div>
          <button
            onClick={onResolveOverdue}
            className="mt-3 inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold transition shadow-lg shadow-red-900/30 cursor-pointer"
          >
            View & Resolve
            <i className="fas fa-arrow-right text-xs" />
          </button>
        </div>
      ) : pendingCount > 0 ? (
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-amber-950/30 via-slate-900/90 to-slate-900 border border-amber-500/20 p-5 shadow-xl flex flex-col justify-between">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/25 flex items-center justify-center shrink-0 text-amber-400">
              <i className="fas fa-tasks text-base" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-black uppercase tracking-widest text-amber-400">
                TASKS IN PROGRESS
              </div>
              <h3 className="text-base font-black text-white mt-0.5">
                {pendingCount} Pending Assignment{pendingCount > 1 ? "s" : ""}
              </h3>
              <p className="text-xs text-slate-400">
                Upcoming deadlines on your calendar this week.
              </p>
            </div>
          </div>
          <button
            onClick={onResolveOverdue}
            className="mt-3 inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-amber-600/90 hover:bg-amber-500 text-white text-xs font-bold transition cursor-pointer"
          >
            View Submissions
            <i className="fas fa-arrow-right text-xs" />
          </button>
        </div>
      ) : (
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-emerald-950/30 via-slate-900/90 to-slate-900 border border-emerald-500/20 p-5 shadow-xl flex flex-col justify-between">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center shrink-0 text-emerald-400">
              <i className="fas fa-check-circle text-base" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-black uppercase tracking-widest text-emerald-400">
                ALL CAUGHT UP
              </div>
              <h3 className="text-base font-black text-white mt-0.5">
                No Pending Overdue Items
              </h3>
              <p className="text-xs text-slate-400">
                All submissions up to date. Excellent work!
              </p>
            </div>
          </div>
          <div className="mt-3 flex items-center gap-2 text-xs text-emerald-400 font-semibold">
            <i className="fas fa-award text-xs" />
            <span>Academic Standing: Exemplary</span>
          </div>
        </div>
      )}
    </div>
  );
};

export default StudentWorkspaceHeader;
