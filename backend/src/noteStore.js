import { emptyNoteContent, noteError } from "./noteService.js";
import { isDeepStrictEqual } from "node:util";
import { noteKind } from "../../shared/noteSpreadsheet.mjs";

export const NOTES_TABLE_SQL = `CREATE TABLE IF NOT EXISTS notes (
  id CHAR(36) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(120) NOT NULL DEFAULT '',
  content JSON NOT NULL,
  plain_text MEDIUMTEXT NOT NULL,
  is_pinned TINYINT(1) NOT NULL DEFAULT 0,
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  deleted_at DATETIME(3) NULL,
  is_purged TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, id),
  INDEX idx_notes_user_list (user_id, is_purged, deleted_at, is_pinned, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`;

function publicNote(row) {
  if (!row || row.is_purged) return null;
  const content = typeof row.content === "string" ? JSON.parse(row.content) : row.content;
  return { id: row.id, title: row.title, content, noteType: noteKind(content),
    plainText: row.plain_text, isPinned: !!row.is_pinned, revision: Number(row.revision),
    deletedAt: row.deleted_at, createdAt: row.created_at, updatedAt: row.updated_at };
}
function missing() { throw noteError("笔记不存在或已永久删除。", 404, "note_not_found"); }
function conflict() { throw noteError("笔记已在其他页面或设备更新，请保留草稿并选择如何处理。", 409, "revision_conflict"); }
function check(row, revision, action) {
  if (!row || row.is_purged) missing();
  if (Number(row.revision) !== revision) conflict();
  if ((action === "restore" || action === "purge") ? !row.deleted_at : !!row.deleted_at) conflict();
}
function duplicate(row, input) {
  if (row.is_purged || row.deleted_at || row.title !== input.title || row.plain_text !== input.plainText
      || !!row.is_pinned !== input.isPinned || !isDeepStrictEqual(publicNote(row).content, input.content)) conflict();
  return publicNote(row);
}
function summary(item) {
  const { content, plainText, ...rest } = item;
  return { ...rest, excerpt: plainText.slice(0, 120) };
}

export class MySqlNoteStore {
  constructor(pool) { this.pool = pool; }
  async get(userId, id) {
    const [rows] = await this.pool.execute("SELECT * FROM notes WHERE user_id = ? AND id = ? AND is_purged = 0", [userId, id]);
    return publicNote(rows[0]);
  }
  async list(userId, { page, pageSize, search, trash }) {
    const pattern = `%${search.replace(/[!%_]/g, "!$&")}%`;
    const where = `user_id = ? AND is_purged = 0 AND deleted_at IS ${trash ? "NOT " : ""}NULL
      AND (title LIKE ? ESCAPE '!' OR plain_text LIKE ? ESCAPE '!')`;
    const params = [userId, pattern, pattern];
    const [[count]] = await this.pool.execute(`SELECT COUNT(*) AS total FROM notes WHERE ${where}`, params);
    const total = Number(count.total);
    const safePage = Math.min(page, Math.max(1, Math.ceil(total / pageSize)));
    const [rows] = await this.pool.query(`SELECT id, title, LEFT(plain_text, 120) AS excerpt, JSON_UNQUOTE(JSON_EXTRACT(content, '$.type')) AS content_type, is_pinned, revision, deleted_at, created_at, updated_at
      FROM notes WHERE ${where} ORDER BY is_pinned DESC, updated_at DESC, id DESC LIMIT ? OFFSET ?`, [...params, pageSize, (safePage - 1) * pageSize]);
    return { items: rows.map(row => ({ id: row.id, title: row.title, excerpt: row.excerpt, noteType: row.content_type === "spreadsheet" ? "spreadsheet" : "document", isPinned: !!row.is_pinned,
      revision: Number(row.revision), deletedAt: row.deleted_at, createdAt: row.created_at, updatedAt: row.updated_at })), total, page: safePage, pageSize };
  }
  async create(userId, id, input) {
    try {
      await this.pool.execute(`INSERT INTO notes (user_id, id, title, content, plain_text, is_pinned) VALUES (?, ?, ?, ?, ?, ?)`,
        [userId, id, input.title, JSON.stringify(input.content), input.plainText, input.isPinned]);
    } catch (error) {
      if (error.code !== "ER_DUP_ENTRY") throw error;
      const [rows] = await this.pool.execute("SELECT * FROM notes WHERE user_id = ? AND id = ?", [userId, id]);
      if (!rows[0]) conflict();
      return duplicate(rows[0], input);
    }
    return this.get(userId, id);
  }
  async mutate(userId, id, revision, action, input) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.execute("SELECT * FROM notes WHERE user_id = ? AND id = ? FOR UPDATE", [userId, id]);
      check(rows[0], revision, action);
      if (action === "update") {
        if (publicNote(rows[0]).noteType !== noteKind(input.content)) throw noteError("笔记类型不能修改，请新建对应类型的笔记。");
        await connection.execute(`UPDATE notes SET title = ?, content = ?, plain_text = ?, is_pinned = ?, revision = revision + 1 WHERE user_id = ? AND id = ?`,
          [input.title, JSON.stringify(input.content), input.plainText, input.isPinned, userId, id]);
      } else if (action === "purge") {
        // Keep only an empty tombstone to prevent a delayed create retry resurrecting deleted text.
        await connection.execute(`UPDATE notes SET title = '', content = ?, plain_text = '', is_pinned = 0, is_purged = 1, revision = revision + 1 WHERE user_id = ? AND id = ?`,
          [JSON.stringify(emptyNoteContent()), userId, id]);
      } else {
        await connection.execute(`UPDATE notes SET deleted_at = ${action === "restore" ? "NULL" : "NOW(3)"}, revision = revision + 1 WHERE user_id = ? AND id = ?`, [userId, id]);
      }
      const [updated] = await connection.execute("SELECT * FROM notes WHERE user_id = ? AND id = ?", [userId, id]);
      await connection.commit();
      return publicNote(updated[0]);
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  }
  update(uid, id, revision, input) { return this.mutate(uid, id, revision, "update", input); }
  change(uid, id, revision, action) { return this.mutate(uid, id, revision, action); }
}

export class MemoryNoteStore {
  constructor() { this.rows = new Map(); }
  key(uid, id) { return `${uid}:${id}`; }
  async get(uid, id) { return structuredClone(publicNote(this.rows.get(this.key(uid, id)))); }
  async list(uid, { page, pageSize, search, trash }) {
    const records = [...this.rows.values()].filter(row => row.user_id === uid && !row.is_purged && !!row.deleted_at === trash
      && `${row.title}\n${row.plain_text}`.toLowerCase().includes(search.toLowerCase()))
      .sort((a, b) => Number(b.is_pinned) - Number(a.is_pinned) || b.updated_at.localeCompare(a.updated_at) || b.id.localeCompare(a.id));
    const safePage = Math.min(page, Math.max(1, Math.ceil(records.length / pageSize)));
    return { items: records.slice((safePage - 1) * pageSize, safePage * pageSize).map(row => summary(publicNote(row))), total: records.length, page: safePage, pageSize };
  }
  async create(uid, id, input) {
    const key = this.key(uid, id);
    if (this.rows.has(key)) return structuredClone(duplicate(this.rows.get(key), input));
    const now = new Date().toISOString();
    this.rows.set(key, { id, user_id: uid, title: input.title, content: structuredClone(input.content), plain_text: input.plainText,
      is_pinned: input.isPinned, revision: 1, deleted_at: null, is_purged: 0, created_at: now, updated_at: now });
    return this.get(uid, id);
  }
  async mutate(uid, id, revision, action, input) {
    const row = this.rows.get(this.key(uid, id));
    check(row, revision, action);
    if (action === "update" && noteKind(row.content) !== noteKind(input.content)) throw noteError("笔记类型不能修改，请新建对应类型的笔记。");
    if (action === "update") Object.assign(row, { title: input.title, content: structuredClone(input.content), plain_text: input.plainText, is_pinned: input.isPinned });
    else if (action === "purge") Object.assign(row, { title: "", content: emptyNoteContent(), plain_text: "", is_pinned: false, is_purged: 1 });
    else row.deleted_at = action === "restore" ? null : new Date().toISOString();
    row.revision++;
    row.updated_at = new Date().toISOString();
    return this.get(uid, id);
  }
  update(uid, id, revision, input) { return this.mutate(uid, id, revision, "update", input); }
  change(uid, id, revision, action) { return this.mutate(uid, id, revision, action); }
}
