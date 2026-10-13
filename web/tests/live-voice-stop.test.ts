import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Socket factice : ne s'ouvre jamais seule ; `close()` déclenche `onclose` comme un navigateur. */
class FakeSocket {
  static OPEN = 1;
  static CONNECTING = 0;
  static last: FakeSocket | null = null;
  readyState = FakeSocket.CONNECTING;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: ((ev: { code: number; reason: string }) => void) | null = null;
  constructor(public url: string) {
    FakeSocket.last = this;
  }
  send() {}
  close() {
    this.readyState = 3;
    queueMicrotask(() => {
      this.onerror?.();
      this.onclose?.({ code: 1000, reason: "" });
    });
  }
}

describe("conversation continue : arrêt pendant l'ouverture", () => {
  beforeEach(() => {
    vi.stubGlobal("WebSocket", FakeSocket);
    vi.stubGlobal("window", globalThis);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("un arrêt volontaire pendant la connexion ne remonte pas comme une panne", async () => {
    const { LiveVoiceSession } = await import("../lib/live-voice");
    const session = new LiveVoiceSession("http://127.0.0.1:8020");
    const onError = vi.fn();
    const onDisconnected = vi.fn();
    FakeSocket.last = null;
    const started = session.start("fr", { onError, onDisconnected });
    await vi.waitFor(() => expect(FakeSocket.last).not.toBeNull());
    await session.stop();
    await expect(started).resolves.toBeUndefined();
    expect(onError).not.toHaveBeenCalled();
    expect(onDisconnected).not.toHaveBeenCalled();
    expect(session.isActive).toBe(false);
  });

  it("un arrêt demandé avant même l'ouverture de la socket abandonne le démarrage", async () => {
    const { LiveVoiceSession } = await import("../lib/live-voice");
    const session = new LiveVoiceSession("http://127.0.0.1:8020");
    FakeSocket.last = null;
    const started = session.start("fr", {});
    await session.stop();
    await expect(started).resolves.toBeUndefined();
    expect(FakeSocket.last).toBeNull();
    expect(session.isActive).toBe(false);
  });

  it("une vraie erreur de la socket courante reste une erreur", async () => {
    const { LiveVoiceSession } = await import("../lib/live-voice");
    const session = new LiveVoiceSession("http://127.0.0.1:8020");
    FakeSocket.last = null;
    const started = session.start("fr", {});
    await vi.waitFor(() => expect(FakeSocket.last).not.toBeNull());
    (FakeSocket.last as FakeSocket | null)?.onerror?.();
    await expect(started).rejects.toThrow();
  });
});
