import { afterEach, describe, expect, it, vi } from "vitest";
import { checkDevices } from "../utils/deviceCheck";

const err = (name, message = "") => Object.assign(new Error(message), { name });
const stream = () => ({ getTracks: () => [{ stop: vi.fn() }] });

function mockGUM(...results) {
  const fn = vi.fn();
  results.forEach((r) => (r instanceof Error ? fn.mockRejectedValueOnce(r) : fn.mockResolvedValueOnce(r)));
  Object.defineProperty(globalThis.navigator, "mediaDevices", { value: { getUserMedia: fn }, configurable: true });
  return fn;
}

describe("checkDevices", () => {
  afterEach(() => vi.restoreAllMocks());
  vi.spyOn(console, "warn").mockImplementation(() => {});

  it("is fine when the browser allows both", async () => {
    mockGUM(stream());
    expect(await checkDevices()).toBe(null);
  });
  it("site blocked in the browser", async () => {
    mockGUM(err("NotAllowedError", "Permission denied"));
    expect(await checkDevices()).toBe("browser");
  });
  it("blocked by Windows / Mac settings (Chrome says 'by system')", async () => {
    mockGUM(err("NotAllowedError", "Permission denied by system"));
    expect(await checkDevices()).toBe("system");
  });
  it("no camera: microphone alone is enough", async () => {
    const gum = mockGUM(err("NotFoundError"), stream());
    expect(await checkDevices()).toBe(null);
    expect(gum).toHaveBeenLastCalledWith({ audio: true });
  });
  it("camera and microphone both busy in another app", async () => {
    mockGUM(err("NotReadableError", "Could not start video source"), err("NotReadableError", "Could not start audio source"));
    expect(await checkDevices()).toBe("busy");
  });
  it("camera busy but microphone free: join", async () => {
    mockGUM(err("NotReadableError"), stream());
    expect(await checkDevices()).toBe(null);
  });
  it("no devices at all: leave it to the class page", async () => {
    mockGUM(err("NotFoundError"), err("NotFoundError"));
    expect(await checkDevices()).toBe(null);
  });
});
