export class MySqlDocLinkStore {
  constructor(pool) {
    this.pool = pool;
  }

  async list(userId) {
    const [rows] = await this.pool.query(
      `
        SELECT id, title, url, note, sort_order
        FROM user_doc_links
        WHERE user_id = :userId
        ORDER BY sort_order ASC, id ASC
      `,
      { userId }
    );
    return rows.map((row) => ({
      id: Number(row.id),
      title: row.title,
      url: row.url,
      note: row.note || "",
      sortOrder: Number(row.sort_order)
    }));
  }

  async replace(userId, links) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.query("DELETE FROM user_doc_links WHERE user_id = :userId", { userId });

      for (let index = 0; index < links.length; index += 1) {
        const link = links[index];
        await connection.query(
          `INSERT INTO user_doc_links (user_id, title, url, note, sort_order)
           VALUES (:userId, :title, :url, :note, :sortOrder)`,
          { userId, title: link.title, url: link.url, note: link.note, sortOrder: index }
        );
      }

      await connection.commit();
      return this.list(userId);
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
}

export class MemoryDocLinkStore {
  constructor() {
    this.linksByUser = new Map();
  }

  async list(userId) {
    return [...(this.linksByUser.get(userId) || [])];
  }

  async replace(userId, links) {
    const saved = links.map((link, index) => ({ id: index + 1, ...link, sortOrder: index }));
    this.linksByUser.set(userId, saved);
    return [...saved];
  }
}
