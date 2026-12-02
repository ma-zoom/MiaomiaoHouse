import { describe, expect, it } from "vitest";
import {
  createSessionService,
  hashToken,
  MemorySessionStore
} from "../src/sessionService.js";

function createTestService(startTime = new Date(2026, 5, 9, 10, 0)) {
  let currentTime = startTime;
  const store = new MemorySessionStore();
  const service = createSessionService({
    store,
    idleMinutes: 10,
    now: () => currentTime
  });

  return {
    store,
    service,
    setTime(date) {
      currentTime = date;
    }
  };
}

describe("session service", () => {
  it("creates a random token and stores only its hash with login ip", async () => {
    const { store, service } = createTestService();
    const issued = await service.issueToken({ ipAddress: "203.0.113.10" });
    const tokenHash = hashToken(issued.token);

    expect(issued.token).toBeTypeOf("string");
    expect(issued.token).not.toBe(tokenHash);
    expect(issued.expiresInSeconds).toBe(600);
    expect(store.sessions.get(tokenHash)).toBeTruthy();
    expect(store.sessions.get(tokenHash).ipAddress).toBe("203.0.113.10");
  });

  it("refreshes expiry when a token is used before timeout", async () => {
    const start = new Date(2026, 5, 9, 10, 0);
    const { store, service, setTime } = createTestService(start);
    const { token } = await service.issueToken();
    const tokenHash = hashToken(token);

    setTime(new Date(2026, 5, 9, 10, 5));
    const session = await service.verifyToken(token);

    expect(session).toBeTruthy();
    expect(store.sessions.get(tokenHash).expiresAt).toEqual(
      new Date(2026, 5, 9, 10, 15)
    );
  });

  it("rejects tokens after ten minutes of inactivity", async () => {
    const { service, setTime } = createTestService();
    const { token } = await service.issueToken();

    setTime(new Date(2026, 5, 9, 10, 10, 1));

    expect(await service.verifyToken(token)).toBeNull();
  });

  it("rejects tokens after logout", async () => {
    const { service } = createTestService();
    const { token } = await service.issueToken();

    await service.logout(token);

    expect(await service.verifyToken(token)).toBeNull();
  });
});
