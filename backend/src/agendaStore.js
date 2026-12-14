import { memoryDeliveryActions, sqlDeliveryActions } from "./agendaDeliveryStore.js";
import { memoryAgendaActions, sqlAgendaActions } from "./agendaActionStore.js";

// 迁移存储显式接收独立连接池，不引入应用配置、建表流程或提醒进程。
export class MemoryAgendaStore {
  deliveries = new Map();
  operations = new Map();
  batches = new Map();
  records = new Map();
  queue = Promise.resolve();

  async personalToShared(userId, personalId, target) {
    return this.transaction(async (tx) => {
      let count = 0;
      for (const record of await tx.workspaceRecords(userId)) {
        const { item, occurrences } = record;
        if (
          item.workspace_id !== String(personalId) ||
          item.visibility !== "personal" ||
          item.repeat_type !== "none" ||
          occurrences.some((row) => row.completion === "done" || row.is_canceled)
        )
          continue;
        count++;
        if (!target) continue;
        item.workspace_id = String(target.id);
        item.visibility = "shared";
        item.owner_user_id = item.updated_by_user_id = String(target.ownerUserId);
        item.version++;
        await tx.put(record);
      }
      return count;
    });
  }

  transaction(action) {
    const run = this.queue.then(async () => {
      const batches = structuredClone(this.batches);
      const records = structuredClone(this.records);
      const operations = structuredClone(this.operations);
      const deliveries = structuredClone(this.deliveries);
      const result = await action({
        ...memoryAgendaActions(records, batches, operations),
        ...memoryDeliveryActions(records, batches, deliveries),
        getBatch: (id) => batches.get(id),
        createBatch: (batch) => {
          if (batches.has(batch.batch_id)) throw new Error("批次已存在");
          batches.set(batch.batch_id, structuredClone(batch));
        },
        saveBatch: (batch) => batches.set(batch.batch_id, structuredClone(batch)),
        insert: (record) => {
          if (records.has(record.item.item_id)) throw new Error("事项来源已迁移");
          records.set(record.item.item_id, structuredClone(record));
        },
        list: (id) => [...records.values()].filter((r) => r.ref?.batch_id === id),
        remove: (id) => {
          for (const [key, row] of records) if (row.ref?.batch_id === id) records.delete(key);
        },
      });
      this.deliveries = deliveries;
      this.operations = operations;
      this.batches = batches;
      this.records = records;
      return structuredClone(result);
    });
    this.queue = run.catch(() => {});
    return run;
  }
}

// 直接读取旧表，不调用可能补齐工作区或写入默认值的 ensureSchema。
// mysql2 默认会将日期转成设备本地时间，以及把 BIGINT 转为可能丢失精度的 Number。
async function rows(connection, sql, values = []) {
  const [result] = await connection.query({
    sql,
    values,
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
  });
  return result;
}

// 盘点和旧表取数共享同一时点。只有显式要求核对切换时才读取权限、成员及队列。
export async function readAgendaSnapshot(connection, { audit = false, lock = false } = {}) {
  const read = (sql) => rows(connection, sql + (lock ? " FOR SHARE" : ""));
  const source = {
    workspaces: await read(
      "SELECT id, owner_user_id, workspace_type, status FROM personal_todo_workspaces ORDER BY id",
    ),
    events: await read("SELECT * FROM calendar_events ORDER BY user_id, event_id"),
    todos: await read("SELECT * FROM personal_todos ORDER BY id"),
  };
  if (audit) {
    // 不查询口令、个人设置、设备密钥、通知正文。报告只输出汇总数字。
    source.accounts = await read(`SELECT id,role,status,UPPER(username)='MAMA' AS shared_owner
      FROM users ORDER BY id`);
    source.roles = await read("SELECT role_key,status FROM roles ORDER BY role_key");
    source.permissions = await read(`SELECT role_key,menu_key,can_access FROM role_menu_permissions
      WHERE menu_key IN ('calendar','personal-todo') ORDER BY role_key,menu_key`);
    source.members = await read(`SELECT workspace_id,user_id,member_role,is_active
      FROM personal_todo_workspace_members ORDER BY workspace_id,user_id`);
    source.jobs = await read(`SELECT id,notification_id,subscription_id,binding_version,user_id,workspace_id,
      remind_at,status,attempts,lease_until,next_attempt_at,expires_at,sent_at FROM web_push_deliveries ORDER BY id`);
    source.notifications = await read(`SELECT id,user_id,type,todo_id,todo_date,is_read,created_at
      FROM user_notifications WHERE type IN ('todo_reminder','calendar_reminder','agenda_reminder') ORDER BY id`);
  }
  return source;
}

export async function readAgendaSource(pool, { audit = false } = {}) {
  const connection = await pool.getConnection();
  try {
    await connection.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
    await connection.query("START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY");
    const source = await readAgendaSnapshot(connection, { audit });
    await connection.commit();
    return source;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

class MysqlImportTransaction {
  constructor(connection) {
    this.connection = connection;
    Object.assign(this, sqlAgendaActions(connection, rows), sqlDeliveryActions(connection, rows));
  }

  async getBatch(id) {
    const [batch] = await rows(
      this.connection,
      "SELECT * FROM agenda_batches WHERE batch_id = ? FOR UPDATE",
      [id],
    );
    return batch;
  }

  async createBatch(batch) {
    // 并发首次导入时，唯一键冲突必须中止当前事务，不能重置另一事务的进度。
    await this.connection.query("INSERT INTO agenda_batches SET ?", [batch]);
  }

  async saveBatch(batch) {
    await this.connection.execute("UPDATE agenda_batches SET processed = ?, status = ? WHERE batch_id = ?", [
      batch.processed,
      batch.status,
      batch.batch_id,
    ]);
  }

  async insert({ item, occurrences, reminder, ref }) {
    await this.connection.query("INSERT INTO agenda_items SET ?", [item]);
    await this.connection.query("INSERT INTO agenda_refs SET ?", [ref]);
    await this.connection.query("INSERT INTO agenda_reminders SET ?", [reminder]);
    for (const row of occurrences) {
      const payload = row.override_payload;
      await this.connection.query("INSERT INTO agenda_occurrences SET ?", [
        { ...row, override_payload: payload == null ? null : JSON.stringify(payload) },
      ]);
    }
  }

  async list(id) {
    const result = new Map();
    const refs = await rows(this.connection, "SELECT * FROM agenda_refs WHERE batch_id = ? FOR UPDATE", [id]);
    for (const ref of refs) result.set(ref.item_id, { ref, occurrences: [] });
    // 统一使用批次锁。回退校验到删除之间不允许并发编辑。
    const read = (table) =>
      rows(
        this.connection,
        "SELECT a.* FROM " +
          table +
          " a JOIN agenda_refs r ON a.item_id = r.item_id WHERE r.batch_id = ? FOR UPDATE",
        [id],
      );
    for (const item of await read("agenda_items")) result.get(item.item_id).item = item;
    for (const reminder of await read("agenda_reminders")) result.get(reminder.item_id).reminder = reminder;
    for (const row of await read("agenda_occurrences")) {
      if (typeof row.override_payload === "string") row.override_payload = JSON.parse(row.override_payload);
      result.get(row.item_id).occurrences.push(row);
    }
    return [...result.values()];
  }

  async remove(id) {
    // 仅删除该批次新插入的父行，外键负责清除本次导入的子行。旧业务表保持原样。
    await this.connection.query(
      "DELETE a FROM agenda_items a JOIN agenda_refs r ON r.item_id = a.item_id WHERE r.batch_id = ?",
      [id],
    );
  }
}

export class MySqlAgendaStore {
  constructor(pool) {
    this.pool = pool;
  }

  // 切换成员关系时复用同一事务。只转移个人清单中的未完成单次事项，系列没有单一完成状态。
  async personalToShared(userId, personalId, target, connection) {
    const source = `agenda_items i LEFT JOIN agenda_refs r ON r.item_id=i.item_id
       LEFT JOIN agenda_batches b ON b.batch_id=r.batch_id`;
    const where = `WHERE i.visibility='personal' AND i.workspace_id=? AND i.owner_user_id=? AND i.is_deleted=0
       AND (r.item_id IS NULL OR b.status='active') AND i.repeat_type='none'
       AND NOT EXISTS (SELECT 1 FROM agenda_occurrences o WHERE o.item_id=i.item_id AND (o.completion='done' OR o.is_canceled=1))`;
    if (!target) {
      const [[row]] = await this.pool.query(`SELECT COUNT(*) AS total FROM ${source} ${where}`, [
        personalId,
        userId,
      ]);
      return Number(row.total);
    }
    const [result] = await connection.query(
      `UPDATE ${source} SET i.workspace_id=?,i.owner_user_id=?,i.visibility='shared',
       i.updated_by_user_id=?,i.updated_at=NOW(3),i.version=i.version+1 ${where}`,
      [target.id, target.ownerUserId, target.ownerUserId, personalId, userId],
    );
    return result.affectedRows;
  }

  async transaction(action) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const result = await action(new MysqlImportTransaction(connection));
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
}
