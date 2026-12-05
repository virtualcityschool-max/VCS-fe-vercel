// Can this page use the camera and microphone? Used by the VCS classroom
// before it opens the 8x8 video frame.

const stopAll = (stream) => stream?.getTracks().forEach((t) => t.stop());

// null = fine (or nothing we can help with); otherwise why the browser
// refused: "browser" (site blocked), "system" (Windows / Mac settings, or
// antivirus), "busy" (another app is using the camera or microphone).
export async function checkDevices() {
  const ask = (c) => navigator.mediaDevices.getUserMedia(c).then(stopAll);
  let err;
  try {
    await ask({ audio: true, video: true });
    return null;
  } catch (e) {
    err = e;
  }
  // No camera (or it can't start): the microphone alone is enough to teach.
  if (["NotFoundError", "OverconstrainedError", "NotReadableError"].includes(err?.name)) {
    try {
      await ask({ audio: true });
      return null;
    } catch (e) {
      err = e;
    }
  }
  console.warn("[classroom] camera/microphone", err?.name, err?.message || "");
  if (err?.name === "NotAllowedError" || err?.name === "SecurityError") {
    return /system/i.test(err.message || "") ? "system" : "browser";
  }
  if (err?.name === "NotReadableError" || err?.name === "AbortError") return "busy";
  return null; // e.g. no microphone at all: let the class page handle it
}
