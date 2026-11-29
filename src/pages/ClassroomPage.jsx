// In-portal video classroom (JaaS = 8x8's hosted Jitsi). A class switched to
// "VCS classroom" by an admin has meeting_link = <site>/classroom/<id>, so
// every existing Join / Start button lands here. The backend checks who may
// join (teacher + admins = moderators, enrolled students = participants),
// marks the student's attendance and hands back a short-lived token.
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useSelector } from "react-redux";
import { axiosInstance } from "../utils";
import { classEnd, classMinutes } from "../utils/classEnd";

const SCRIPT_ID = "jaas-external-api";

function loadJitsiScript(appId) {
  if (window.JitsiMeetExternalAPI) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.getElementById(SCRIPT_ID);
    const script = existing || document.createElement("script");
    script.addEventListener("load", () => resolve(), { once: true });
    script.addEventListener(
      "error",
      () => {
        script.remove(); // so the next try loads it again instead of waiting forever
        reject(new Error("script"));
      },
      { once: true },
    );
    if (!existing) {
      script.id = SCRIPT_ID;
      script.async = true;
      script.src = `https://8x8.vc/${appId}/external_api.js`;
      document.head.appendChild(script);
    }
  });
}


const timeText = (d) => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

// "7:30 – 8:30 AM GMT+3" in the viewer's own time zone.
function classTimes(s) {
  if (!s?.scheduled_at) return "";
  const start = new Date(s.scheduled_at);
  const end = classEnd(s);
  const zone =
    new Intl.DateTimeFormat([], { timeZoneName: "short" })
      .formatToParts(start)
      .find((p) => p.type === "timeZoneName")?.value || "";
  return `${timeText(start)} – ${timeText(end)}${zone ? ` ${zone}` : ""}`;
}

// "4:05" / "1:02:09"
function clock(ms) {
  const t = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

// The live clock: counts down to the start, then shows how long the class has
// been running and how much is left.
function ClassClock({ live, now }) {
  if (!live?.scheduled_at) return null;
  const start = new Date(live.scheduled_at).getTime();
  const plannedMs = classMinutes(live) * 60000;
  if (live.status === "ended" || live.status === "cancelled" || live.status === "missed") {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-300">
        <i className="fas fa-flag-checkered" aria-hidden="true" /> Class {live.status}
      </span>
    );
  }
  if (now < start && live.status !== "live") {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-amber-200">
        <i className="fas fa-hourglass-half text-amber-300" aria-hidden="true" />
        Starts in <span className="tabular-nums">{clock(start - now)}</span>
      </span>
    );
  }
  const from = live.started_at ? new Date(live.started_at).getTime() : start;
  const elapsed = now - from;
  const over = elapsed > plannedMs;
  return (
    <span className={`inline-flex items-center gap-1.5 text-sm font-semibold ${over ? "text-rose-200" : "text-emerald-200"}`}>
      <span className={`inline-block w-2 h-2 rounded-full ${over ? "bg-rose-400" : "bg-emerald-400"} animate-pulse`} />
      Running <span className="tabular-nums">{clock(elapsed)}</span>
      <span className="font-normal text-slate-300">
        {over ? `· ${clock(elapsed - plannedMs)} over time` : `· ${clock(plannedMs - elapsed)} left`}
      </span>
    </span>
  );
}

function TeacherBadge({ live }) {
  if (!live) return null;
  return live.teacher_joined ? (
    <span className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-200 border border-emerald-400/30">
      <i className="fas fa-check" aria-hidden="true" /> Teacher has joined
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-200 border border-amber-400/30">
      <span className="inline-block w-2 h-2 rounded-full bg-amber-400 animate-pulse" /> Waiting for the teacher…
    </span>
  );
}

const homeFor = (role) =>
  role === "teacher" ? "/teacher" : role === "admin" ? "/admin/live-classes" : role === "student" ? "/student" : "/";

export default function ClassroomPage() {
  const { id } = useParams();
  const role = useSelector((s) => s.auth.role);
  const holder = useRef(null);
  const apiRef = useRef(null);
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null); // { text, meetLink }
  const [left, setLeft] = useState(false);
  const [live, setLive] = useState(null); // status poll: started? teacher in?
  const [skew, setSkew] = useState(0); // server clock - this device's clock
  const [now, setNow] = useState(() => Date.now());
  const [teacherArrived, setTeacherArrived] = useState(false); // short "teacher joined" banner
  const teacherWasIn = useRef(null);

  // Clock tick.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // Every 15 s: class status and whether the teacher has come in.
  useEffect(() => {
    if (!info || left) return undefined; // nothing to watch after leaving
    let stop = false;
    let hideBanner;
    let t;
    const poll = async () => {
      try {
        // The exact class this page opened (a saved weekly link opens this week's class).
        const { data } = await axiosInstance.get(`/classroom/sessions/${info.session?.id || id}/classroom/status/`);
        if (stop) return;
        if (data.server_time) setSkew(new Date(data.server_time).getTime() - Date.now());
        if (teacherWasIn.current === false && data.teacher_joined) {
          setTeacherArrived(true);
          clearTimeout(hideBanner);
          hideBanner = setTimeout(() => setTeacherArrived(false), 8000);
        }
        teacherWasIn.current = !!data.teacher_joined;
        setLive(data);
        // The admin moved the class back to Google Meet (e.g. an emergency):
        // leave this room and open the class link again. The server then
        // records the join and sends everyone to the Meet.
        if (data.video_provider === "meet" && data.meeting_link) {
          stop = true;
          clearInterval(t);
          apiRef.current?.dispose();
          apiRef.current = null;
          setError({ moved: true, text: "Your class has moved to Google Meet. Taking you there now…", meetLink: data.meeting_link });
          setTimeout(() => window.location.reload(), 3000);
          return;
        }
        if (["ended", "cancelled", "missed"].includes(data.status)) {
          stop = true;
          clearInterval(t);
        }
      } catch { /* keep the last known state */ }
    };
    poll();
    t = setInterval(poll, 15000);
    return () => { stop = true; clearInterval(t); clearTimeout(hideBanner); };
  }, [id, info, left]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let data;
      // A teacher opening the class link starts the class on the server
      // (same as the Start button), so nothing extra is needed here.
      try {
        ({ data } = await axiosInstance.get(`/classroom/sessions/${id}/classroom/`));
      } catch (e) {
        if (cancelled) return;
        const body = e?.response?.data || {};
        // A class that runs on Google Meet (e.g. switched back): go straight there.
        if (e?.response?.status === 409 && body.meeting_link && !String(body.meeting_link).includes("/classroom/")) {
          window.location.replace(body.meeting_link);
          return;
        }
        const next = body.next_class?.scheduled_at
          ? ` Next class: ${new Date(body.next_class.scheduled_at).toLocaleString([], { weekday: "long", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}.`
          : "";
        setError({
          text: (body.error || "We couldn't open this class. Please try again in a minute.") + next,
          meetLink: body.meeting_link && !String(body.meeting_link).includes("/classroom/") ? body.meeting_link : null,
        });
        return;
      }
      if (cancelled) return;
      setInfo(data);
      try {
        await loadJitsiScript(data.room.split("/")[0]);
      } catch {
        if (!cancelled) setError({ text: "The video service didn't load. Check your internet and reload the page." });
        return;
      }
      if (cancelled || !holder.current) return;
      const api = new window.JitsiMeetExternalAPI(data.domain, {
        roomName: data.room,
        jwt: data.jwt,
        parentNode: holder.current,
        userInfo: { displayName: data.display_name || "" },
        width: "100%",
        height: "100%",
        configOverwrite: {
          prejoinConfig: { enabled: true },
          disableDeepLinking: true,
          // No "invite people" / copy-room-link: the only way in is the VCS
          // class link, which checks the login and the enrolment.
          disableInviteFunctions: true,
          hideConferenceSubject: false,
          startWithAudioMuted: !data.moderator,
          subject: data.session?.title || "VCS class",
        },
        interfaceConfigOverwrite: { SHOW_PROMOTIONAL_CLOSE_PAGE: false, MOBILE_APP_PROMO: false },
      });
      api.addListener("readyToClose", () => {
        setLeft(true);
        api.dispose();
        apiRef.current = null;
      });
      apiRef.current = api;
    })();
    return () => {
      cancelled = true;
      apiRef.current?.dispose();
      apiRef.current = null;
    };
  }, [id]);

  const s = info?.session;

  if (error || left) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center px-4">
        <div className="w-full max-w-lg rounded-2xl border border-white/10 bg-slate-900/80 p-6 sm:p-8 text-center">
          <div
            className={`mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full ${
              left ? "bg-emerald-500/15 text-emerald-300" : "bg-amber-500/15 text-amber-300"
            }`}
          >
            <i className={`fas ${left ? "fa-check" : "fa-video"} text-2xl`} aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-semibold text-white">{left ? "You left the class" : error?.moved ? "Class moved to Google Meet" : "Can't open the class"}</h1>
          <p className="mt-3 text-base text-slate-200">
            {left ? "Your attendance has been recorded. You can rejoin while the class is running." : error.text}
          </p>
          <div className="mt-6 flex flex-col sm:flex-row gap-3 justify-center">
            {left && (
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="h-11 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-base font-semibold"
              >
                Rejoin
              </button>
            )}
            {error?.meetLink && (
              <a
                href={error.meetLink}
                className="h-11 px-5 inline-flex items-center justify-center rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-base font-semibold"
              >
                Open in Google Meet
              </a>
            )}
            <Link
              to={homeFor(role)}
              className="h-11 px-5 inline-flex items-center justify-center rounded-xl border border-white/15 text-slate-100 text-base font-semibold hover:bg-white/5"
            >
              Back to my dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-[100dvh] bg-slate-950 text-slate-100 flex flex-col">
      <header className="flex items-center gap-3 px-4 sm:px-6 h-16 border-b border-white/10 bg-slate-900/80 shrink-0">
        <Link to={homeFor(role)} className="text-slate-200 hover:text-white text-sm font-semibold inline-flex items-center gap-2">
          <i className="fas fa-arrow-left" aria-hidden="true" /> Dashboard
        </Link>
        <div className="min-w-0 flex-1 text-center">
          <p className="truncate text-base font-semibold text-white">{s?.title || "Opening your class…"}</p>
          {s && (
            <p className="truncate text-sm text-slate-300">
              {s.course_title && <span>{s.course_title}</span>}
              {s.teacher_name && (
                <span>
                  {s.course_title ? " · " : ""}Teacher: <span className="text-slate-100 font-semibold">{s.teacher_name}</span>
                </span>
              )}
              {s.scheduled_at && (
                <span>
                  {" · "}
                  <i className="fas fa-clock text-cyan-300 mr-1" aria-hidden="true" />
                  <span className="text-cyan-200 font-semibold">{classTimes(s)}</span>
                </span>
              )}
            </p>
          )}
        </div>
        {info && (
          <span
            className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
              info.moderator ? "bg-indigo-500/20 text-indigo-200" : "bg-emerald-500/15 text-emerald-200"
            }`}
          >
            {info.moderator ? "Host" : "Student"}
          </span>
        )}
      </header>
      {live && (
        <div className="relative flex flex-wrap items-center justify-center gap-x-4 gap-y-1 px-4 py-2 border-b border-white/10 bg-slate-900/60 shrink-0">
          <ClassClock live={live} now={now + skew} />
          <TeacherBadge live={live} />
          {teacherArrived && (
            <div
              role="status"
              className="absolute left-1/2 top-full z-10 mt-2 -translate-x-1/2 rounded-xl bg-emerald-600 px-4 py-2 text-base font-semibold text-white shadow-lg"
            >
              <i className="fas fa-chalkboard-user mr-2" aria-hidden="true" />
              Your teacher has joined the class
            </div>
          )}
        </div>
      )}
      <div ref={holder} className="flex-1 min-h-0 bg-black">
        {!info && (
          <div className="h-full flex items-center justify-center text-slate-200 text-base gap-3">
            <i className="fas fa-spinner animate-spin" aria-hidden="true" /> Opening your class…
          </div>
        )}
      </div>
    </div>
  );
}
