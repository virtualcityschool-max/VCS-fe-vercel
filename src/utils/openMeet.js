// Opens a Google Meet (or other class) link from any Join button.
// In a new tab where possible. If the phone blocks it (iPhone/iPad and the
// installed app block windows opened after a server check), go to the link
// directly: the phone then hands it to the Google Meet app, or opens it in
// the browser, and the student comes back to VCS afterwards.
// A VCS classroom link (<site>/classroom/<id>) opens on the site the user is
// on, so previews and localhost don't jump to the live site.
export function classroomHref(link) {
  try {
    const url = new URL(link, window.location.origin);
    const vcsHost =
      /(^|\.)virtualcityschool\.com$/.test(url.hostname) ||
      url.hostname === "localhost" ||
      url.hostname === "127.0.0.1";
    if (vcsHost && /^\/classroom\/\d+\/?$/.test(url.pathname) && url.origin !== window.location.origin) {
      return `${window.location.origin}${url.pathname}`;
    }
  } catch { /* not a URL */ }
  return link;
}

export function openMeet(link) {
  if (!link) return false;
  link = classroomHref(link);
  let win = null;
  try {
    win = window.open(link, "_blank");
  } catch {
    win = null;
  }
  if (win) {
    try { win.opener = null; } catch { /* cross-origin already */ }
    return true;
  }
  window.location.assign(link);
  return true;
}
