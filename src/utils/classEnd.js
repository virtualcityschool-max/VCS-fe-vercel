// One place that says how long a class is and when it ends, so the admin
// views, the portals and the classroom page all agree.

// Students can join a running class until 90 minutes after its start.
export const MAX_CLASS_MIN = 90;

// The planned length: class_minutes (set when the class is planned), else how
// long an older class really ran, else 60.
export function classMinutes(s) {
  return Number(s?.class_minutes) || Number(s?.duration_mins) || 60;
}

// When the class ends: when it was ended by hand, else its planned end.
export function classEnd(s) {
  if (s?.ended_at) return new Date(s.ended_at);
  return new Date(new Date(s.scheduled_at).getTime() + classMinutes(s) * 60000);
}

// Until when a class still marked live counts as running. A class can run
// over its planned length; students can still join until 90 minutes after
// the start, so admins see it as live that long too.
export function liveUntil(s) {
  if (s?.ended_at) return new Date(s.ended_at);
  const start = new Date(s.scheduled_at).getTime();
  return new Date(start + Math.max(classMinutes(s), MAX_CLASS_MIN) * 60000);
}
