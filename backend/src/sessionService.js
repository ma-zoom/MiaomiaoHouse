import crypto from "node:crypto";

const TOKEN_BYTES = 32;

export function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export class MemorySessionStore {
  constructor() {
    this.sessions = new Map();
  }

  async create(session) {
    this.sessions.set(session.tokenHash, { ...session });
  }

  async find(tokenHash) {
    return this.sessions.get(tokenHash) ?? null;
  }

  async touch(tokenHash, lastActiveAt, expiresAt) {
    const session = this.sessions.get(tokenHash);

    if (session && !session.revokedAt) {
      session.lastActiveAt = lastActiveAt;
      session.expiresAt = expiresAt;
    }
  }

  async revoke(tokenHash, revokedAt) {
    const session = this.sessions.get(tokenHash);

    if (session) {
      session.revokedAt = revokedAt;
    }
  }

  async listActive(nowDate = new Date()) {
    const currentTime = nowDate.getTime();
    return [...this.sessions.values()]
      .filter((session) => !session.revokedAt && session.expiresAt.getTime() > currentTime)
      .map(toPublicActiveSession)
      .sort((left, right) => right.lastActiveAt.getTime() - left.lastActiveAt.getTime());
  }

  async revokeByUserId(userId, revokedAt) {
    let revokedCount = 0;
    for (const session of this.sessions.values()) {
      if (session.userId === userId && !session.revokedAt) {
        session.revokedAt = revokedAt;
        revokedCount += 1;
      }
    }
    return revokedCount;
  }

  async cleanExpired(nowDate = new Date()) {
    const currentTime = nowDate.getTime();
    for (const [key, session] of this.sessions.entries()) {
      if (session.expiresAt.getTime() < currentTime || session.revokedAt) {
        this.sessions.delete(key);
      }
    }
  }
}

export function createSessionService({ store, idleMinutes = 10, now = () => new Date() }) {
  const idleMs = idleMinutes * 60 * 1000;

  function createExpiry(baseTime) {
    return new Date(baseTime.getTime() + idleMs);
  }

  async function issueToken({ ipAddress = "", user } = {}) {
    const token = crypto.randomBytes(TOKEN_BYTES).toString("base64url");
    const tokenHash = hashToken(token);
    const currentTime = now();
    const expiresAt = createExpiry(currentTime);

    await store.create({
      tokenHash,
      createdAt: currentTime,
      lastActiveAt: currentTime,
      expiresAt,
      revokedAt: null,
      ipAddress,
      userId: user?.id ?? null,
      user: user ?? null
    });

    return {
      token,
      expiresInSeconds: idleMs / 1000
    };
  }

  async function verifyToken(token) {
    if (!token) {
      return null;
    }

    const tokenHash = hashToken(token);
    const session = await store.find(tokenHash);
    const currentTime = now();

    if (!session || session.revokedAt) {
      return null;
    }

    if (session.expiresAt.getTime() <= currentTime.getTime()) {
      return null;
    }

    const expiresAt = createExpiry(currentTime);
    await store.touch(tokenHash, currentTime, expiresAt);

    return {
      ...session,
      tokenHash,
      lastActiveAt: currentTime,
      expiresAt
    };
  }

  async function logout(token) {
    if (!token) {
      return;
    }

    await store.revoke(hashToken(token), now());
  }

  async function listActiveSessions() {
    if (!store || typeof store.listActive !== "function") {
      return [];
    }

    return store.listActive(now());
  }

  async function revokeUserSessions(userId) {
    if (!store || typeof store.revokeByUserId !== "function") {
      return 0;
    }

    return store.revokeByUserId(Number(userId), now());
  }

  async function cleanExpired() {
    if (store && typeof store.cleanExpired === "function") {
      await store.cleanExpired(now());
    }
  }

  return {
    expiresInSeconds: idleMs / 1000,
    issueToken,
    verifyToken,
    logout,
    listActiveSessions,
    revokeUserSessions,
    cleanExpired
  };
}

function toPublicActiveSession(session) {
  return {
    userId: session.userId,
    username: session.user?.username ?? "",
    displayName: session.user?.displayName ?? session.user?.username ?? "",
    role: session.user?.role ?? "",
    ipAddress: session.ipAddress ?? "",
    createdAt: session.createdAt,
    lastActiveAt: session.lastActiveAt,
    expiresAt: session.expiresAt
  };
}
