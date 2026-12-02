export class MySqlSessionStore {
  constructor(pool) {
    this.pool = pool;
  }

  async create(session) {
    await this.pool.execute(
      `INSERT INTO auth_sessions
        (token_hash, user_id, ip_address, created_at, last_active_at, expires_at, revoked_at)
       VALUES
        (:tokenHash, :userId, :ipAddress, :createdAt, :lastActiveAt, :expiresAt, :revokedAt)`,
      session
    );
  }

  async find(tokenHash) {
    const [rows] = await this.pool.execute(
      `SELECT s.token_hash,
              s.user_id,
              s.ip_address,
              s.created_at,
              s.last_active_at,
              s.expires_at,
              s.revoked_at,
              u.username,
              u.display_name,
              u.role,
              u.status,
              u.auth_type,
              u.created_at AS user_created_at,
              u.updated_at AS user_updated_at
         FROM auth_sessions s
         JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = :tokenHash
        LIMIT 1`,
      { tokenHash }
    );

    const row = rows[0];

    if (!row) {
      return null;
    }

    return {
      tokenHash: row.token_hash,
      userId: Number(row.user_id),
      ipAddress: row.ip_address,
      createdAt: toDate(row.created_at),
      lastActiveAt: toDate(row.last_active_at),
      expiresAt: toDate(row.expires_at),
      revokedAt: row.revoked_at ? toDate(row.revoked_at) : null,
      user: {
        id: Number(row.user_id),
        username: row.username,
        displayName: row.display_name,
        role: row.role,
        status: row.status,
        authType: row.auth_type,
        createdAt: row.user_created_at ? toDate(row.user_created_at).toISOString() : null,
        updatedAt: row.user_updated_at ? toDate(row.user_updated_at).toISOString() : null
      }
    };
  }

  async touch(tokenHash, lastActiveAt, expiresAt) {
    await this.pool.execute(
      `UPDATE auth_sessions
          SET last_active_at = :lastActiveAt,
              expires_at = :expiresAt
        WHERE token_hash = :tokenHash
          AND revoked_at IS NULL`,
      { tokenHash, lastActiveAt, expiresAt }
    );
  }

  async revoke(tokenHash, revokedAt) {
    await this.pool.execute(
      `UPDATE auth_sessions
          SET revoked_at = :revokedAt
        WHERE token_hash = :tokenHash
          AND revoked_at IS NULL`,
      { tokenHash, revokedAt }
    );
  }

  async listActive(nowDate = new Date()) {
    const [rows] = await this.pool.execute(
      `SELECT s.user_id,
              s.ip_address,
              s.created_at,
              s.last_active_at,
              s.expires_at,
              u.username,
              u.display_name,
              u.role
         FROM auth_sessions s
         JOIN users u ON u.id = s.user_id
        WHERE s.revoked_at IS NULL
          AND s.expires_at > :nowDate
        ORDER BY s.last_active_at DESC`,
      { nowDate }
    );

    return rows.map((row) => ({
      userId: Number(row.user_id),
      username: row.username,
      displayName: row.display_name || row.username,
      role: row.role,
      ipAddress: row.ip_address ?? "",
      createdAt: toDate(row.created_at),
      lastActiveAt: toDate(row.last_active_at),
      expiresAt: toDate(row.expires_at)
    }));
  }

  async revokeByUserId(userId, revokedAt) {
    const [result] = await this.pool.execute(
      `UPDATE auth_sessions
          SET revoked_at = :revokedAt
        WHERE user_id = :userId
          AND revoked_at IS NULL`,
      { userId, revokedAt }
    );

    return result.affectedRows;
  }

  async cleanExpired(nowDate = new Date()) {
    await this.pool.execute(
      `DELETE FROM auth_sessions WHERE expires_at < :now OR revoked_at IS NOT NULL`,
      { now: nowDate }
    );
  }
}

function toDate(value) {
  return value instanceof Date ? value : new Date(value);
}
