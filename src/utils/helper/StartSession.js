import { openMeet } from "../openMeet";

const DAY_MAP = { SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6 };

  const SESSION_DURATION_MS = 90 * 60 * 1000; // max 90 minutes
  // Students can join 15 minutes before the class (founder 2026-11-29). Same as the server.
  export const STUDENT_EARLY_JOIN_MIN = 15;
  const SESSION_EARLY_BUFFER_MS = STUDENT_EARLY_JOIN_MIN * 60 * 1000;
  const SESSION_WINDOW_MS  = SESSION_DURATION_MS;

  export const isWithinSessionWindow = (scheduleAt) => {
    if (!scheduleAt) return true;
    const now = Date.now();
    const start = new Date(scheduleAt).getTime();
    const windowStart = start - SESSION_EARLY_BUFFER_MS;
    const windowEnd = start + SESSION_DURATION_MS;
    return now >= windowStart && now <= windowEnd;
  };

  export const isTooEarly = (scheduleAt) => {
    if (!scheduleAt) return false;
    const now = Date.now();
    const start = new Date(scheduleAt).getTime();
    return now < (start - SESSION_EARLY_BUFFER_MS);
  };

  export const isSessionExpired = (scheduleAt) => {
    if (!scheduleAt) return false;
    const now = Date.now();
    const start = new Date(scheduleAt).getTime();
    return now > (start + SESSION_DURATION_MS);
  };
  /**
   * Where a class stands for a student right now:
   *  "upcoming"  – more than 60 min before the start
   *  "open"      – join window open (60 min before the start until the start)
   *  "live"      – the teacher has started it, or the start time has passed
   *  "ended"     – ended/missed, or 90 min past the start
   *  "cancelled"
   */
  export const getSessionPhase = (session, now = Date.now()) => {
    const status = session?.status;
    if (status === "cancelled") return "cancelled";
    if (status === "ended" || status === "missed" || session?.ended_at) return "ended";
    const at = session?.scheduled_at || session?.schedule_at;
    const start = at ? new Date(at).getTime() : NaN;
    if (Number.isNaN(start)) return status === "live" ? "live" : "upcoming";
    if (now > start + SESSION_DURATION_MS) return "ended";
    if (status === "live" || now >= start) return "live";
    if (now >= start - SESSION_EARLY_BUFFER_MS) return "open";
    return "upcoming";
  };

  export const isSessionOver = (session, now = Date.now()) => {
    const phase = getSessionPhase(session, now);
    return phase === "ended" || phase === "cancelled";
  };

  export const canStudentJoin = (session, now = Date.now()) => {
    const phase = getSessionPhase(session, now);
    return phase === "live" || phase === "open";
  };

  export const getWindowLabel =(scheduleAt, timeZone, abbr = "") => {
    if (scheduleAt) {
      const windowStart = new Date(scheduleAt);
      const windowEnd = new Date(windowStart.getTime() + SESSION_WINDOW_MS);
      const opts = { hour: "2-digit", minute: "2-digit", ...(timeZone ? { timeZone } : {}) };
      const label = `${windowStart.toLocaleTimeString([], opts)} – ${windowEnd.toLocaleTimeString([], opts)}`;
      return abbr ? `${label} ${abbr}` : label;
    }
    return "";
  };

  export const formatScheduleTime = (dateString) => {
    const date = new Date(dateString);
    return date.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });
  };

  export const formatDate = (dateString) => {
    const date = new Date(dateString);
    return date.toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
    });
  };
  export const handleJoinSession = async (sessionId, meeting_link, scheduled_at) => {
    if (isSessionExpired(scheduled_at)) {
      return false;
    }
    if (meeting_link) {
      openMeet(meeting_link);
      return true;
    }
    return false;
  };