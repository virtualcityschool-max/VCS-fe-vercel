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
import { STUDENT_EARLY_JOIN_MIN } from "../utils/helper/StartSession";
import { getTimezoneAbbr } from "../utils/validation";
import { waLink } from "../utils/whatsapp";
import { checkDevices } from "../utils/deviceCheck";

const SCRIPT_ID = "jaas-external-api";

const SCRIPT_TIMEOUT_MS = 20000;

function loadJitsiScript(appId) {
  if (window.JitsiMeetExternalAPI) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.getElementById(SCRIPT_ID);
    const script = existing || document.createElement("script");
    const fail = () => {
      clearTimeout(timer);
      script.remove(); // so the next try loads it again instead of waiting forever
      reject(new Error("script"));
    };
    // Blocked (school / office network, ad blocker) or very slow: say so
    // instead of showing a black box for ever.
    const timer = setTimeout(fail, SCRIPT_TIMEOUT_MS);
    script.addEventListener("load", () => { clearTimeout(timer); resolve(); }, { once: true });
    script.addEventListener("error", fail, { once: true });
    if (!existing) {
      script.id = SCRIPT_ID;
      script.async = true;
      script.src = `https://8x8.vc/${appId}/external_api.js`;
      document.head.appendChild(script);
    }
  });
}


const timeText = (d, tz) =>
  d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", ...(tz ? { timeZone: tz } : {}) });

// "7:30 – 8:30 AM PKT" in the time zone of the user's profile (as on the
// dashboard), labelled.
function classTimes(s, tz) {
  if (!s?.scheduled_at) return "";
  const zone = getTimezoneAbbr(tz);
  return `${timeText(new Date(s.scheduled_at), tz)} – ${timeText(classEnd(s), tz)}${zone ? ` ${zone}` : ""}`;
}

const dayTime = (iso, tz) =>
  new Date(iso).toLocaleString([], {
    weekday: "long", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", ...(tz ? { timeZone: tz } : {}),
  });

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
  // Counted from the class time, even when the teacher opened the room early.
  if (now < start) {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-amber-200">
        <i className="fas fa-hourglass-half text-amber-300" aria-hidden="true" />
        Starts in <span className="tabular-nums">{clock(start - now)}</span>
      </span>
    );
  }
  const elapsed = now - start;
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

const FINISHED = ["ended", "cancelled", "missed"];

// When the video connection fails (often a phone that went to another app,
// which pauses the page), rejoin by ourselves this many times in this many
// minutes before showing the error screen.
const AUTO_REJOINS = 3;
const AUTO_REJOIN_WINDOW_MS = 10 * 60000;

// The page opened inside WhatsApp / Facebook / Instagram's own browser.
const IN_APP_BROWSER = typeof navigator !== "undefined" && /WhatsApp|FBAN|FBAV|Instagram|; wv\)/i.test(navigator.userAgent || "");

const UA = typeof navigator !== "undefined" ? navigator.userAgent || "" : "";
const IS_WINDOWS = /Windows/i.test(UA);
const IS_MAC = /Macintosh|Mac OS X/i.test(UA) && !/iPhone|iPad|iPod/i.test(UA);
// Ask for the camera and microphone on our own page first (Chrome / Edge,
// not iPhone or in-app browsers). The class video runs in an 8x8 frame that
// only says "Permission not granted"; here we can tell why and show the fix
// (2026-12-05: Windows teachers could not unmute).
const CHECK_DEVICES =
  typeof navigator !== "undefined" &&
  !!navigator.mediaDevices?.getUserMedia &&
  /Chrome|Edg\//.test(UA) &&
  !/iPhone|iPad|iPod|CriOS/i.test(UA) &&
  !IN_APP_BROWSER;

const B = ({ children }) => <strong className="text-amber-200 font-semibold">{children}</strong>;

function DeviceHelp({ issue }) {
  const steps = {
    browser: [
      <>Click the <B>lock / settings icon</B> on the left of the address bar (next to virtualcityschool.com).</>,
      <>Set <B>Camera</B> and <B>Microphone</B> to <B>Allow</B>.</>,
      <>Click <B>Try again</B> below.</>,
    ],
    system: IS_MAC
      ? [
          <>Open <B>System Settings → Privacy &amp; Security → Camera</B> and turn it on for your browser (Chrome / Edge).</>,
          <>Do the same in <B>Privacy &amp; Security → Microphone</B>.</>,
          <>Quit the browser completely, open it again and open the class link.</>,
        ]
      : [
          <>Press the <B>Windows key</B>, type <B>Camera privacy settings</B> and open it.</>,
          <>Turn on <B>Camera access</B>, <B>Let apps access your camera</B> and <B>Let desktop apps access your camera</B>.</>,
          <>Do the same in <B>Microphone privacy settings</B> (type it in the Windows search).</>,
          <>Check the laptop's <B>camera cover</B> or <B>camera-off key</B> (HP: a key with a crossed-out camera), and any antivirus <B>webcam protection</B>.</>,
          <>Close all browser windows, open the browser again and open the class link.</>,
        ],
    busy: [
      <>Close other apps that use the camera or microphone: <B>Zoom, Teams, Skype, WhatsApp</B>, the Camera app, or another class tab.</>,
      <>Click <B>Try again</B> below.</>,
    ],
  }[issue.kind];
  const title = {
    browser: "Your browser is blocking the camera and microphone",
    system: IS_WINDOWS ? "Windows is blocking the camera and microphone" : IS_MAC ? "Your Mac is blocking the camera and microphone" : "Your device is blocking the camera and microphone",
    busy: "Another app is using your camera or microphone",
  }[issue.kind];
  return (
    <div className="absolute inset-0 z-10 overflow-y-auto bg-slate-950 px-4 py-6 sm:py-10">
      <div className="mx-auto w-full max-w-2xl rounded-2xl border border-amber-400/30 bg-slate-900/90 p-6 sm:p-8">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-amber-500/15 text-amber-300">
          <i className="fas fa-microphone-slash text-xl" aria-hidden="true" />
        </div>
        <h2 className="text-2xl md:text-3xl font-semibold text-white">{title}</h2>
        <p className="mt-2 text-base text-slate-200">Others can't hear or see you until this is fixed. It takes a minute:</p>
        <ol className="mt-4 space-y-3 list-decimal pl-6 text-base text-slate-100">
          {steps.map((s, i) => <li key={i}>{s}</li>)}
        </ol>
        <div className="mt-6 flex flex-col sm:flex-row gap-3">
          <button type="button" onClick={issue.retry} className="h-11 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-base font-semibold">
            Try again
          </button>
          <button type="button" onClick={issue.skip} className="h-11 px-5 rounded-xl border border-white/15 text-slate-100 text-base font-semibold hover:bg-white/5">
            Join without camera and mic
          </button>
        </div>
        <a
          href={waLink(`Hi, my camera/microphone doesn't work in the VCS classroom (${issue.kind}, ${IS_WINDOWS ? "Windows" : IS_MAC ? "Mac" : "other"}).`)}
          target="_blank"
          rel="noreferrer"
          className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-emerald-300 hover:text-emerald-200"
        >
          <i className="fab fa-whatsapp text-base" aria-hidden="true" /> Still stuck? Message us on WhatsApp
        </a>
      </div>
    </div>
  );
}

export default function ClassroomPage() {
  const { id } = useParams();
  const role = useSelector((s) => s.auth.role);
  const tz = useSelector((s) => s.auth.profile?.timezone) || undefined;
  const holder = useRef(null);
  const apiRef = useRef(null);
  const [info, setInfo] = useState(null);
  // { title?, text, next? (class time when too early), moved?, retry?, code? (video error name) }
  const [error, setError] = useState(null);
  const [left, setLeft] = useState(false);
  const [live, setLive] = useState(null); // status poll: started? teacher in?
  const [skew, setSkew] = useState(0); // server clock - this device's clock
  const [now, setNow] = useState(() => Date.now());
  const [teacherArrived, setTeacherArrived] = useState(false); // short "teacher joined" banner
  const teacherWasIn = useRef(null);
  // Each automatic rejoin opens the room again (fresh token, no pre-join screen).
  const [attempt, setAttempt] = useState(0);
  const [reconnecting, setReconnecting] = useState(false);
  const rejoins = useRef([]); // times of the automatic rejoins
  const waitingRejoin = useRef(null); // visibilitychange listener while the page is hidden
  const [checkingDevices, setCheckingDevices] = useState(false);
  const [deviceIssue, setDeviceIssue] = useState(null); // { kind, retry(), skip() }

  useEffect(() => () => {
    if (waitingRejoin.current) document.removeEventListener("visibilitychange", waitingRejoin.current);
  }, []);

  const closeRoom = () => {
    apiRef.current?.dispose();
    apiRef.current = null;
  };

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
    let reopen;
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
        // records the join, puts the student on the Meet's guest list and
        // sends them to the Meet.
        if (data.video_provider === "meet" && data.meeting_link) {
          stop = true;
          clearInterval(t);
          closeRoom();
          setError({ moved: true, title: "Class moved to Google Meet", text: "Your class has moved to Google Meet. Taking you there now…" });
          reopen = setTimeout(() => window.location.reload(), 3000);
          return;
        }
        // Ended by the teacher or an admin, or closed automatically: nobody
        // stays in the room without a teacher.
        if (FINISHED.includes(data.status)) {
          stop = true;
          clearInterval(t);
          closeRoom();
          setError({ title: "The class has ended", text: "Thank you for joining. Your attendance has been recorded." });
        }
      } catch { /* keep the last known state */ }
    };
    poll();
    t = setInterval(poll, 15000);
    return () => { stop = true; clearInterval(t); clearTimeout(hideBanner); clearTimeout(reopen); };
  }, [id, info, left]);

  // A student who came too early: when the class opens for them.
  const opensAt = error?.next && role === "student"
    ? new Date(error.next).getTime() - STUDENT_EARLY_JOIN_MIN * 60000
    : null;

  // Count down and open the class by itself when it's time (same day only).
  useEffect(() => {
    if (!opensAt) return undefined;
    const wait = opensAt - Date.now();
    if (wait > 6 * 3600000) return undefined;
    const t = setTimeout(() => window.location.reload(), Math.max(1000, wait + 2000));
    return () => clearTimeout(t);
  }, [opensAt]);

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
        const meet = body.meeting_link && !String(body.meeting_link).includes("/classroom/") ? body.meeting_link : null;
        // A class that runs on Google Meet (switched back, or the classroom
        // couldn't open): the server has recorded the join; go straight there.
        if ((e?.response?.status === 409 || e?.response?.status === 503) && meet) {
          window.location.replace(meet);
          return;
        }
        setError({
          text: body.error || "We couldn't open this class. Please try again in a minute.",
          next: body.next_class?.scheduled_at || null, // shown in the profile's time zone
          retry: !body.error || e?.response?.status >= 500,
        });
        return;
      }
      if (cancelled) return;
      setInfo(data);
      // Camera / microphone first (once per page): show the fix ourselves
      // instead of 8x8's "Permission not granted".
      if (CHECK_DEVICES && attempt === 0) {
        setCheckingDevices(true);
        for (;;) {
          const kind = await checkDevices();
          if (cancelled) return;
          if (!kind) break;
          const again = await new Promise((resolve) =>
            setDeviceIssue({ kind, retry: () => resolve(true), skip: () => resolve(false) }),
          );
          setDeviceIssue(null);
          if (cancelled) return;
          if (!again) break;
        }
        setCheckingDevices(false);
      }
      try {
        await loadJitsiScript(data.room.split("/")[0]);
      } catch {
        if (!cancelled) {
          setError({
            title: "The video didn't load",
            text: "Your internet or network may be blocking the class video (8x8.vc). Try again, or switch to mobile data or another Wi-Fi.",
            retry: true,
          });
        }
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
          // An automatic rejoin goes straight back in.
          prejoinConfig: { enabled: attempt === 0 },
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
      api.addListener("videoConferenceJoined", () => setReconnecting(false));
      api.addListener("readyToClose", () => {
        setLeft(true);
        api.dispose();
        apiRef.current = null;
      });
      // A failure inside the video room. Most are a lost connection (a phone
      // that switched to another app, weak Wi-Fi): rejoin by ourselves, once
      // the page is on screen again. Only when that keeps failing (or the
      // key / user limit is refused every time) show our message, with the
      // error's name so a screenshot tells us what happened.
      api.addListener("errorOccurred", (ev) => {
        const err = ev?.error || {};
        if (!err.isFatal) return;
        const code = [err.type, err.name].filter(Boolean).join(" · ") || "unknown";
        console.warn("[classroom] video error", code, err.message || "");
        api.dispose();
        apiRef.current = null;
        const t = Date.now();
        rejoins.current = rejoins.current.filter((x) => t - x < AUTO_REJOIN_WINDOW_MS);
        if (rejoins.current.length < AUTO_REJOINS) {
          rejoins.current.push(t);
          setReconnecting(true);
          const rejoin = () => {
            if (document.visibilityState === "hidden") return;
            document.removeEventListener("visibilitychange", rejoin);
            waitingRejoin.current = null;
            setAttempt((a) => a + 1);
          };
          if (document.visibilityState === "hidden") {
            waitingRejoin.current = rejoin;
            document.addEventListener("visibilitychange", rejoin);
          } else {
            setTimeout(rejoin, 2000);
          }
          return;
        }
        setReconnecting(false);
        setError({
          title: "The class video stopped",
          text: "We tried to reconnect a few times but the class video keeps stopping. Check your internet and try again; if it keeps happening, message us on WhatsApp.",
          code,
          retry: true,
        });
      });
      apiRef.current = api;
    })();
    return () => {
      cancelled = true;
      apiRef.current?.dispose();
      apiRef.current = null;
    };
  }, [id, attempt]);

  const s = info?.session;

  if (error || left) {
    const tone = left ? "emerald" : error?.moved || opensAt ? "indigo" : "amber";
    const toneCls = {
      emerald: "bg-emerald-500/15 text-emerald-300",
      indigo: "bg-indigo-500/15 text-indigo-300",
      amber: "bg-amber-500/15 text-amber-300",
    }[tone];
    const icon = left ? "fa-check" : error?.moved ? "fa-right-left" : opensAt ? "fa-hourglass-half" : "fa-video";
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center px-4 sm:px-6">
        <div className="w-full max-w-2xl rounded-2xl border border-white/10 bg-slate-900/80 p-6 sm:p-10 text-center">
          <div className={`mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full ${toneCls}`}>
            <i className={`fas ${icon} text-2xl`} aria-hidden="true" />
          </div>
          <h1 className="text-3xl md:text-4xl font-semibold text-white">
            {left ? "You left the class" : error?.title || (opensAt ? "Your class hasn't opened yet" : "Can't open the class")}
          </h1>
          <p className="mt-3 text-base text-slate-200">
            {left ? "Your attendance has been recorded. You can rejoin while the class is running." : error.text}
            {!left && error?.next && <> Next class: <strong className="text-indigo-200 font-semibold">{dayTime(error.next, tz)} {getTimezoneAbbr(tz)}</strong>.</>}
          </p>
          {!left && error?.code && (
            <p className="mt-3 text-sm text-slate-300">
              {IN_APP_BROWSER && <span className="block mb-1 text-amber-200">Tip: open the class link in Chrome or Safari, not inside WhatsApp, and keep this page open during class.</span>}
              Error code: <span className="font-mono">{error.code}</span>
            </p>
          )}
          {opensAt && opensAt > now + skew && (
            <p className="mt-4 text-lg font-semibold text-indigo-200">
              Opens in <span className="tabular-nums">{clock(opensAt - (now + skew))}</span>
              <span className="block text-sm font-normal text-slate-300">This page opens the class by itself.</span>
            </p>
          )}
          <div className="mt-6 flex flex-col sm:flex-row gap-3 justify-center">
            {(left || error?.retry || error?.moved) && (
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="h-11 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-base font-semibold"
              >
                {left ? "Rejoin" : error?.moved ? "Go to Google Meet" : "Try again"}
              </button>
            )}
            <Link
              to={homeFor(role)}
              className="h-11 px-5 inline-flex items-center justify-center rounded-xl border border-white/15 text-slate-100 text-base font-semibold hover:bg-white/5"
            >
              Back to my dashboard
            </Link>
          </div>
          {!left && !error?.moved && (
            <a
              href={waLink(`Hi, I can't open my class (class ${s?.id || id}). ${error?.text || ""}${error?.code ? ` Error code: ${error.code}` : ""}`)}
              target="_blank"
              rel="noreferrer"
              className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-emerald-300 hover:text-emerald-200"
            >
              <i className="fab fa-whatsapp text-base" aria-hidden="true" /> Need help? Message us on WhatsApp
            </a>
          )}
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
          <h1 className="truncate text-base sm:text-lg font-semibold text-white">{s?.title || "Opening your class…"}</h1>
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
                  <span className="text-cyan-200 font-semibold">{classTimes(s, tz)}</span>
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
      {IN_APP_BROWSER && (
        <p className="px-4 py-1.5 text-center text-xs sm:text-sm text-amber-200 bg-amber-500/10 border-b border-amber-400/20 shrink-0">
          Keep this page open during class. Going to another app can stop the video; for the best result open the link in Chrome or Safari.
        </p>
      )}
      <div ref={holder} className="relative flex-1 min-h-0 bg-black">
        {reconnecting && (
          <div role="status" className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-black/80 text-slate-100 text-base text-center px-4">
            <span className="inline-flex items-center gap-3 font-semibold">
              <i className="fas fa-spinner animate-spin text-cyan-300" aria-hidden="true" /> Connection lost. Reconnecting to your class…
            </span>
            <span className="text-sm text-slate-300">You don't need to do anything.</span>
          </div>
        )}
        {deviceIssue && <DeviceHelp issue={deviceIssue} />}
        {checkingDevices && !deviceIssue && (
          <div role="status" className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-slate-950 text-slate-100 text-base text-center px-4">
            <span className="inline-flex items-center gap-3 font-semibold">
              <i className="fas fa-microphone text-cyan-300" aria-hidden="true" /> Checking your camera and microphone…
            </span>
            <span className="text-sm text-slate-300">If your browser asks, click <strong className="text-cyan-200 font-semibold">Allow</strong>.</span>
          </div>
        )}
        {!info && (
          <div className="h-full flex items-center justify-center text-slate-200 text-base gap-3">
            <i className="fas fa-spinner animate-spin" aria-hidden="true" /> Opening your class…
          </div>
        )}
      </div>
    </div>
  );
}
