import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { PageHeader } from '../components/common/PageHeader';
import { inputCls } from '../components/common/FormControls';
import { AlertTriangle, CalendarDays, Check, ChevronLeft, ChevronRight, Copy, Info, Plus, Radio, Search, Share2, Square, Users, Video, X } from 'lucide-react';
import { AdminPlanClassModal } from '../components/common/AdminPlanClassModal';
import { SessionChangeButtons, canChangeSession } from '../components/common/SessionChangeButtons';
import { MissedClassesReview } from '../components/MissedClassesReview';
import { classroomHref } from '../../utils/openMeet';
import { classEnd, liveUntil } from '../../utils/classEnd';
// @ts-ignore
import DigitalSessionClock from '../../components/common/DigitalSessionClock';

// A teacher can open a class up to 60 minutes before its time (same as the server).
const TEACHER_EARLY_MIN = 60;

type Phase = 'live' | 'late' | 'missed' | 'soon' | 'later' | 'ended' | 'cancelled';

const PHASE_STYLE: Record<Phase, { label: string; pill: string }> = {
  live: { label: 'Live now', pill: 'bg-rose-500/15 text-rose-300 border-rose-500/40' },
  late: { label: 'Should have started', pill: 'bg-amber-500/15 text-amber-300 border-amber-500/40' },
  missed: { label: 'Missed', pill: 'bg-rose-500/15 text-rose-300 border-rose-500/40' },
  soon: { label: 'Starting soon', pill: 'bg-sky-500/15 text-sky-300 border-sky-500/40' },
  later: { label: 'Scheduled', pill: 'bg-slate-500/15 text-slate-300 border-slate-500/30' },
  ended: { label: 'Ended', pill: 'bg-slate-700/30 text-slate-400 border-slate-600/40' },
  cancelled: { label: 'Cancelled', pill: 'bg-slate-700/30 text-slate-500 border-slate-600/40 line-through' },
};

const mins = (ms: number) => Math.max(0, Math.round(ms / 60000));
const dur = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ''}`.trim() : `${m} min`);

// Live Classes: today's Google Meet classes with who is in them, and a Join
// button so an admin can drop in and observe a class.
export const LiveClassesView: React.FC = () => {
  const { sessions = [], rawAttendanceAll = [], subjects = [], reload, tzIana, setCurrentView, resolveMissedSession, cancelUpcomingSession, setVideoProvider, endSession, can } = useApp() as any;
  const canResolve = can('manage_academics');
  const [mode, setMode] = useState<'upcoming' | 'past'>('upcoming');
  const [dayOffset, setDayOffset] = useState(0);
  const [missedReviewOpen, setMissedReviewOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [now, setNow] = useState(Date.now());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isPlanClassOpen, setIsPlanClassOpen] = useState(false);
  // The missed class being moved; opens the planner already filled in.
  const [rescheduling, setRescheduling] = useState<any>(null);

  // Countdowns tick every 30 s; classes and attendance refresh every minute.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    const r = setInterval(() => reload('sessions', 'attendance'), 60000);
    reload('sessions', 'attendance');
    return () => { clearInterval(t); clearInterval(r); };
  }, []);

  const tzAbbr = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('en-US', { timeZoneName: 'short', ...(tzIana ? { timeZone: tzIana } : {}) })
        .formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value || 'AST';
    } catch { return 'AST'; }
  }, [tzIana]);

  const dayKey = useMemo(() => {
    const d = new Date(now + dayOffset * 86400000);
    return d.toLocaleDateString('en-CA', tzIana ? { timeZone: tzIana } : undefined);
  }, [now, dayOffset, tzIana]);
  const dayLabel = new Date(now + dayOffset * 86400000).toLocaleDateString('en-GB', {
    weekday: 'long', day: 'numeric', month: 'long', ...(tzIana ? { timeZone: tzIana } : {}),
  });
  const timeOf = (d: Date) => {
    const t = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', ...(tzIana ? { timeZone: tzIana } : {}) });
    return `${t} ${tzAbbr}`;
  };

  const attendanceBySession = useMemo(() => {
    const m = new Map<string, any[]>();
    rawAttendanceAll.forEach((a: any) => {
      const k = String(a.session);
      m.set(k, [...(m.get(k) || []), a]);
    });
    return m;
  }, [rawAttendanceAll]);

  const rowsFor = (key: string | null) => {
    const q = query.trim().toLowerCase();
    return sessions
      .filter((s: any) => (key === null ? s.status === 'missed' : s.date === key))
      .map((s: any) => {
        const r = s._raw || {};
        const start = new Date(r.scheduled_at);
        // A class ended by hand ends when it was ended, not at its planned time.
        const end = classEnd(r);
        const t = now;
        const att = attendanceBySession.get(String(r.id)) || [];
        const teacherJoined = att.some((a: any) => a.participant_role === 'teacher' && a.joined_at);
        // A class still live may run over its planned length: it stays live
        // as long as students can join (90 minutes from the start).
        const isPastEnd = t > (r.status === 'live' ? liveUntil(r) : end).getTime();
        // A class is missed if marked missed in DB, teacher never joined, or scheduled time passed without starting.
        // It stays flagged as missed until an admin resolves it (held / cancelled / rescheduled / dismissed).
        const isMissed =
          r.status === 'missed' ||
          s.status === 'missed' ||
          s.teacherNotJoined ||
          (isPastEnd && r.status === 'live' && !teacherJoined) ||
          (r.status === 'scheduled' && t > start.getTime() + 15 * 60000);

        const phase: Phase =
          r.status === 'cancelled' ? 'cancelled'
          : isMissed ? 'missed'
          : isPastEnd ? 'ended'
          : r.status === 'live' ? 'live'
          : r.status === 'ended' ? 'ended'
          : t >= start.getTime() ? 'late'
          : start.getTime() - t <= 60 * 60000 ? 'soon'
          : 'later';
        const inNow = (a: any) => a.joined_at && !a.left_at;
        const studentsAtt = att.filter((a: any) => a.participant_role !== 'teacher');
        const subject = subjects.find((x: any) => x.id === String(r.course));
        return {
          id: String(r.id), r, start, end, phase,
          title: r.title, course: r.course_title || subject?.name || '', batch: subject?.batchName || '',
          teacher: r.teacher_name || 'No teacher', link: r.meeting_link || '', jaas: r.video_provider === 'jaas',
          expected: r.enrollment_count ?? null,
          teacherIn: att.some((a: any) => a.participant_role === 'teacher' && inNow(a)),
          // The site only sees someone press Join; Google Meet does not tell it when
          // they leave. So show WHEN they joined, never "in the class now".
          teacherJoinedAt: (att.find((a: any) => a.participant_role === 'teacher' && a.joined_at) || {}).joined_at || null,
          teacherJoined,
          // Room can't change once the teacher may open the class (60 min before)
          // or anyone has joined: a teacher already in Meet would be split from
          // the students.
          switchLocked: r.status === 'live' || att.some((a: any) => a.joined_at)
            || t >= start.getTime() - TEACHER_EARLY_MIN * 60000,
          studentsNow: studentsAtt.filter(inNow).length,
          present: studentsAtt.filter((a: any) => a.status === 'present').length,
          late: studentsAtt.filter((a: any) => a.status === 'late').length,
          absent: studentsAtt.filter((a: any) => a.status === 'absent').length,
        };
      })
      .filter((x: any) => !q || `${x.title} ${x.course} ${x.batch} ${x.teacher}`.toLowerCase().includes(q))
      .sort((a: any, b: any) => a.start.getTime() - b.start.getTime());
  };
  const keyFor = (offset: number) =>
    new Date(now + offset * 86400000).toLocaleDateString('en-CA', tzIana ? { timeZone: tzIana } : undefined);
  const labelFor = (offset: number) =>
    new Date(now + offset * 86400000).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', ...(tzIana ? { timeZone: tzIana } : {}) });
  // Today drives the live sections and counts; the chosen day drives "Past classes".
  const todayRows = useMemo(() => rowsFor(keyFor(0)), [sessions, now, attendanceBySession, subjects, query]);
  const rows = useMemo(() => (mode === 'upcoming' ? todayRows : rowsFor(dayKey)), [todayRows, sessions, dayKey, now, attendanceBySession, subjects, query, mode]);
  // Next 7 days for the "coming up" list.
  const nextDays = useMemo(
    () => [1, 2, 3, 4, 5, 6, 7].map((o) => ({ offset: o, label: o === 1 ? `Tomorrow · ${labelFor(o)}` : labelFor(o), rows: rowsFor(keyFor(o)).filter((x: any) => x.phase !== 'cancelled') })),
    [sessions, now, attendanceBySession, subjects, query]
  );

  const group = (phases: Phase[]) => todayRows.filter((x: any) => phases.includes(x.phase));
  // Every unresolved missed class, whatever its day, newest first.
  const missedRows = useMemo(() => rowsFor(null).filter((x: any) => x.phase === 'missed').reverse(), [sessions, now, attendanceBySession, subjects, query]);
  const liveRows = group(['live', 'late']);
  const upcomingTodayRows = group(['soon', 'later']);
  const endedRows = rows.filter((x: any) => x.phase === 'ended' || x.phase === 'cancelled' || x.phase === 'missed').reverse();

  const comingUp = nextDays.reduce((n, d) => n + d.rows.length, 0);
  const kpis = [
    { label: 'Live now', value: todayRows.filter((x: any) => x.phase === 'live').length, tint: 'text-rose-400' },
    { label: 'Missed / not started', value: missedRows.length + todayRows.filter((x: any) => x.phase === 'late').length, tint: 'text-amber-400' },
    { label: 'Upcoming today', value: upcomingTodayRows.length, tint: 'text-sky-400' },
    { label: 'Coming up · next 7 days', value: comingUp, tint: 'text-slate-100' },
  ];

  const Row: React.FC<{ x: any }> = ({ x }) => {
    const st = PHASE_STYLE[x.phase as Phase];
    const t = now;
    const timing =
      x.phase === 'live' ? `Live for ${dur(mins(t - x.start.getTime()))} · ${t > x.end.getTime() ? `running over (planned end ${timeOf(x.end)})` : `ends ${timeOf(x.end)}`}`
      : x.phase === 'late' ? `Was due ${dur(mins(t - x.start.getTime()))} ago`
      : x.phase === 'missed' ? `${x.start.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(tzIana ? { timeZone: tzIana } : {}) })} · ${x.r.status === 'live' ? `teacher not joined · open until ${timeOf(liveUntil(x.r))}` : 'never started'}`
      : x.phase === 'soon' || x.phase === 'later' ? `Starts in ${dur(mins(x.start.getTime() - t))}`
      : x.phase === 'cancelled' ? 'Cancelled'
      : `Ended ${timeOf(x.end)}`;
    // A flagged class that is still open keeps its Join button.
    const ended = x.phase === 'ended' || x.phase === 'cancelled' || (x.phase === 'missed' && x.r.status !== 'live');
    return (
      <div className={`grid grid-cols-12 gap-3 items-center px-4 py-3 border-t border-[#1E2648]/60 ${x.phase === 'live' ? 'bg-rose-500/[0.04]' : ''}`}>
        <div className="col-span-4 md:col-span-2">
          <div className="text-sm font-bold text-slate-100 font-mono">{timeOf(x.start)}</div>
          <div className="text-xs text-slate-500">{timing}</div>
          {!ended && (
            <div className="mt-1">
              <DigitalSessionClock
                scheduledAt={x.start.toISOString()}
                status={x.phase === 'live' ? 'live' : 'scheduled'}
                variant="inline"
              />
            </div>
          )}
        </div>
        <div className="col-span-8 md:col-span-4 min-w-0">
          <div className="text-sm font-semibold text-slate-100 truncate">{x.course || x.title}</div>
          <div className="text-xs text-slate-400 truncate">
            {x.batch && <span className="text-sky-300">{x.batch} · </span>}
            {x.title !== x.course ? x.title : ''}
          </div>
          {x.link && (
            <div className="text-xs text-indigo-300/80 font-mono truncate mt-0.5 select-all hover:text-indigo-200">
              {x.jaas ? 'VCS classroom (in the website)' : x.link.replace(/^https?:\/\//, '')}
            </div>
          )}
        </div>
        <div className="col-span-6 md:col-span-2 min-w-0">
          <div className="text-[13px] text-slate-200 truncate">{x.teacher}</div>
          <div className={`text-xs ${x.teacherIn ? 'text-emerald-400' : x.phase === 'late' || x.phase === 'live' ? 'text-amber-300' : 'text-slate-500'}`}>
            {x.teacherIn ? `● Joined ${x.teacherJoinedAt ? timeOf(new Date(x.teacherJoinedAt)) : ''}` : ended ? (x.teacherJoined ? 'Taught the class' : 'Did not join') : x.phase === 'late' || x.phase === 'live' ? 'Not in the class yet' : ''}
          </div>
        </div>
        <div className="col-span-6 md:col-span-2 text-xs">
          {ended ? (
            <span className="text-slate-400">
              <span className="text-emerald-400">{x.present}</span> present · <span className="text-amber-400">{x.late}</span> late · <span className="text-rose-400">{x.absent}</span> absent
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-slate-200">
              <Users className="w-3.5 h-3.5 text-indigo-400" />
              {x.phase === 'live' || x.phase === 'late' ? <><b>{x.studentsNow}</b> joined</> : null}
              {x.expected != null && <span className="text-slate-500">{x.phase === 'live' || x.phase === 'late' ? ` of ${x.expected}` : `${x.expected} enrolled`}</span>}
            </span>
          )}
        </div>
        <div className="col-span-12 md:col-span-2 flex items-center justify-end gap-1.5 flex-wrap">
          <span className={`px-2 py-0.5 rounded-full border text-xs font-semibold whitespace-nowrap ${st.pill}`}>
            {x.phase === 'live' && <span className="inline-block w-1.5 h-1.5 rounded-full bg-rose-400 mr-1 animate-pulse align-middle" />}
            {st.label}
          </span>
          {x.link && (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(x.link);
                  setCopiedId(x.id);
                  setTimeout(() => setCopiedId(null), 2000);
                }}
                title={x.jaas ? "Copy class link" : "Copy Google Meet Link"}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold bg-[#1E2648] hover:bg-[#2A3563] text-slate-200 hover:text-white border border-[#2A3563]/50 transition"
              >
                {copiedId === x.id ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-xs text-emerald-300">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-indigo-400" />
                    <span className="text-xs text-slate-300">Copy</span>
                  </>
                )}
              </button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(`Join Class: ${x.title || x.course}\n${x.jaas ? 'Class link' : 'Google Meet Link'}: ${x.link}`)}`}
                target="_blank"
                rel="noreferrer"
                title={x.jaas ? "Share class link on WhatsApp" : "Share Google Meet Link on WhatsApp"}
                className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-400 border border-emerald-500/30 transition"
              >
                <Share2 className="w-3 h-3" />
              </a>
            </div>
          )}
          {/* Not once students can join or the class is running: that would split it between two rooms. */}
          {!ended && canResolve && !x.switchLocked && x.phase !== 'live' && x.phase !== 'late' && (
            <button
              type="button"
              onClick={() => setVideoProvider(x.id, x.jaas ? 'meet' : 'jaas')}
              title={x.jaas ? 'Runs in the VCS classroom. Click to go back to Google Meet.' : 'Runs on Google Meet. Click to use the VCS classroom inside the website.'}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold border transition whitespace-nowrap cursor-pointer ${x.jaas ? 'bg-cyan-500/15 text-cyan-200 border-cyan-400/40 hover:bg-cyan-500/25' : 'bg-[#1E2648] text-slate-200 border-[#2A3563]/50 hover:bg-[#2A3563]'}`}
            >
              <Radio className="w-3 h-3" /> {x.jaas ? 'VCS classroom' : 'Meet'}
            </button>
          )}
          {/* Emergency: a running VCS-classroom class can go back to Google Meet;
              everyone in the classroom is sent there by the class page. */}
          {!ended && canResolve && x.jaas && x.switchLocked && (
            <button
              type="button"
              onClick={() => setVideoProvider(x.id, 'meet', { emergency: true })}
              title="If the VCS classroom is not working, move this running class to Google Meet. Everyone in it is sent there."
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold border transition whitespace-nowrap cursor-pointer bg-amber-500/15 text-amber-200 border-amber-400/40 hover:bg-amber-500/25"
            >
              <AlertTriangle className="w-3 h-3" /> Move to Meet
            </button>
          )}
          {/* A VCS-classroom link opens whichever class of the series is on now,
              so a later week's row has no Join (it would open today's class). */}
          {!ended && x.link && !(x.jaas && x.phase === 'later') && (
            <a
              href={classroomHref(x.link)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white whitespace-nowrap bg-[#6D5BFF] hover:bg-[#5B47FB] transition"
            >
              <Video className="w-3.5 h-3.5" /> Join
            </a>
          )}
          {!ended && !x.link && <span className="text-xs text-amber-300">No Meet link</span>}
          {(x.phase === 'live' || x.r?.status === 'live') && canResolve && (
            <button
              type="button"
              onClick={() => endSession(x.id, x.title || x.course)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white shadow-sm border border-rose-500/50 transition whitespace-nowrap active:scale-95 cursor-pointer"
              title="Force end this live class now"
            >
              <Square className="w-3 h-3 fill-current" /> End Class
            </button>
          )}
          {(x.phase === 'soon' || x.phase === 'later') && canChangeSession(x.r) && canResolve && (
            <SessionChangeButtons onReschedule={() => setRescheduling(x.r)} onCancel={() => cancelUpcomingSession(x.id)} />
          )}
          {(x.phase === 'missed' || x.r?.status === 'missed') && canResolve && (
            <span className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => resolveMissedSession(x.id, 'held')}
                className="px-2 py-1 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white whitespace-nowrap cursor-pointer transition shadow-xs"
                title="Record this class as held / taught"
              >
                Held
              </button>
              <button
                type="button"
                onClick={() => setRescheduling(x.r)}
                className="px-2 py-1 rounded-lg text-xs font-semibold bg-[#6D5BFF] hover:bg-[#5B47FB] text-white whitespace-nowrap cursor-pointer transition shadow-xs"
                title="Book a new time for this class"
              >
                Reschedule
              </button>
              <button
                type="button"
                onClick={() => resolveMissedSession(x.id, 'cancelled')}
                className="px-2 py-1 rounded-lg text-xs font-semibold border border-rose-500/40 text-rose-300 hover:bg-rose-500/10 whitespace-nowrap cursor-pointer transition"
                title="Mark this class as cancelled"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => resolveMissedSession(x.id, 'held', 'Dismissed by admin')}
                className="px-2 py-1 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 whitespace-nowrap cursor-pointer transition"
                title="Dismiss this alert and mark as resolved"
              >
                Dismiss
              </button>
            </span>
          )}
        </div>
      </div>
    );
  };

  const Section: React.FC<{ title: string; icon: any; tone: string; items: any[]; empty?: string }> = ({ title, icon: Icon, tone, items, empty }) =>
    items.length === 0 && !empty ? null : (
      <div className="rounded-2xl border border-[#232D52] bg-[#121831] overflow-hidden">
        <div className="flex items-center gap-2 px-4 py-2.5 bg-[#0E1428] text-xs font-bold uppercase tracking-wider">
          <Icon className={`w-3.5 h-3.5 ${tone}`} />
          <span className={tone}>{title}</span>
          <span className="text-slate-500 font-mono">{items.length}</span>
        </div>
        {items.length === 0 ? <div className="px-4 py-6 text-center text-xs text-slate-500 border-t border-[#1E2648]/60">{empty}</div> : items.map((x) => <Row key={x.id} x={x} />)}
      </div>
    );

  const tab = (id: 'upcoming' | 'past', label: string) => (
    <button
      onClick={() => { setMode(id); setDayOffset(0); }}
      className={`px-4 py-2 rounded-lg text-xs font-semibold ${mode === id ? 'bg-[#6D5BFF] text-white' : 'text-slate-400 hover:text-white'}`}
    >
      {label}
    </button>
  );

  return (
    <div className="space-y-6 w-full animate-in fade-in duration-150">
      <PageHeader
        title="Live Planned Classes"
        subtitle="Classes running now and coming up. Join any class to see how it is going."
        primaryAction={{
          label: 'Plan New Class',
          icon: Plus,
          onClick: () => setIsPlanClassOpen(true),
          cap: 'manage_academics',
        }}
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((k) => (
          <div key={k.label} className="p-4 rounded-xl border border-[#232D52] bg-[#121831]">
            <div className="text-xs text-slate-400">{k.label}</div>
            <div className={`text-2xl font-bold font-mono mt-1 ${k.tint}`}>{k.value}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-col md:flex-row md:items-center gap-3">
        <div className="flex items-center gap-1 p-1 rounded-xl border border-[#232D52] bg-[#121831] w-fit">
          {tab('upcoming', 'Now & coming up')}
          {tab('past', 'Past classes')}
        </div>
        {mode === 'past' && (
          <div className="flex items-center gap-1 p-1 rounded-xl border border-[#232D52] bg-[#121831] w-fit">
            <button onClick={() => setDayOffset((d) => d - 1)} className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#1A2346]"><ChevronLeft className="w-4 h-4" /></button>
            <span className="flex items-center gap-1.5 px-3 text-xs text-slate-300"><CalendarDays className="w-3.5 h-3.5 text-sky-300" />{dayOffset === 0 ? `Today · ${dayLabel}` : dayLabel}</span>
            <button disabled={dayOffset >= 0} onClick={() => setDayOffset((d) => Math.min(0, d + 1))} className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#1A2346] disabled:opacity-30"><ChevronRight className="w-4 h-4" /></button>
          </div>
        )}
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search class, subject, batch or teacher…" className={`${inputCls} pl-9`} />
        </div>
      </div>

      {mode === 'upcoming' && (
        <div className="flex items-start gap-2 p-3 rounded-xl border border-sky-500/20 bg-sky-500/[0.06] text-xs text-slate-300">
          <Info className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
          <span>
            Join opens the class in Google Meet with the Google account signed in to this browser. <b className="text-white">virtualcityschool@gmail.com</b> hosts every class. To ensure everyone enters without asking to join: in Meet, open <b>Host controls</b> (shield icon), keep <b>Host management ON</b>, and set <b>Meeting access</b> to <b>Open</b>. Teachers and enrolled students are also automatically added as invited guests on the Google Calendar event so they enter directly. <b className="text-white">"Joined"</b> means the person pressed Join on this website at that time; the website cannot see who has since left Google Meet.
          </span>
        </div>
      )}

      {mode === 'upcoming' ? (
        <>
          <Section title="Live now" icon={Radio} tone="text-rose-300" items={liveRows} empty="No class is running at the moment." />
          {liveRows.some((x: any) => x.phase === 'late') && (
            <div className="flex items-center gap-2 text-xs text-amber-300 -mt-3">
              <AlertTriangle className="w-3.5 h-3.5" /> “Should have started” means the class time has begun but the teacher has not started it. After 15 minutes it moves to Missed until someone resolves it. A class that opened by itself also moves to Missed when the teacher has not joined after 20 minutes; students can still enter until its end time.
            </div>
          )}
          <Section title="Upcoming today" icon={CalendarDays} tone="text-sky-300" items={upcomingTodayRows} empty="No more classes scheduled for today." />
          {missedRows.length > 0 && (
            <div className="rounded-2xl border border-rose-500/40 bg-[#121831] overflow-hidden shadow-xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 bg-rose-950/30 border-b border-rose-500/30">
                <div className="flex items-center gap-2.5">
                  <div className="p-1.5 rounded-lg bg-rose-500/20 text-rose-300">
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-rose-200 flex items-center gap-2">
                      <span>Missed / Not Started — Needs a Decision</span>
                      <span className="px-2 py-0.5 text-xs rounded-full bg-rose-500/30 text-rose-300 font-mono font-bold">
                        {missedRows.length} classes
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Teacher did not join or start. Mark as held if taught offline, cancel, reschedule, or dismiss.
                    </p>
                  </div>
                </div>
                {canResolve && (
                  <button
                    type="button"
                    onClick={() => setMissedReviewOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition cursor-pointer shadow-xs shrink-0"
                    title="See each missed class and mark it held or cancelled"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Review list ({missedRows.length})</span>
                  </button>
                )}
              </div>
              <div className="divide-y divide-[#1E2648]/60">
                {missedRows.map((x: any) => <Row key={x.id} x={x} />)}
              </div>
            </div>
          )}
          {nextDays.filter((d) => d.rows.length).map((d) => (
            <Section key={d.offset} title={d.label} icon={CalendarDays} tone="text-slate-300" items={d.rows} />
          ))}
          {liveRows.length + upcomingTodayRows.length + comingUp === 0 && (
            <div className="text-center text-xs text-slate-500">
              No classes planned for the next 7 days. Plan classes with the{' '}
              <button onClick={() => setIsPlanClassOpen(true)} className="text-sky-300 hover:underline">Plan New Class</button> button.
            </div>
          )}
        </>
      ) : (
        <Section title={dayOffset === 0 ? 'Ended today' : 'Classes held'} icon={CalendarDays} tone="text-slate-300" items={endedRows} empty="No classes held on this day." />
      )}

      <AdminPlanClassModal
        isOpen={isPlanClassOpen}
        onClose={() => setIsPlanClassOpen(false)}
      />
      <AdminPlanClassModal
        isOpen={!!rescheduling}
        reschedule={rescheduling}
        onClose={() => setRescheduling(null)}
      />
      <MissedClassesReview
        isOpen={missedReviewOpen}
        onClose={() => setMissedReviewOpen(false)}
        classes={sessions.filter((s: any) => s.status === 'missed').sort((a: any, b: any) => `${b.date} ${b.startTime}`.localeCompare(`${a.date} ${a.startTime}`))}
      />
    </div>
  );
};
