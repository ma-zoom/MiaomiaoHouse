import { isDeepStrictEqual } from "node:util";

// 在既有存储的同一事务中读写事项、重复例外与请求回执。待核对的迁移批次不可见。
export function memoryAgendaActions(records, batches, operations) {
  function getRecord(id) {
    const record = records.get(id);
    if (!record) return null;
    const batch = record.ref && batches.get(record.ref.batch_id);
    if (record.ref && batch?.status !== "active") return null;
    return structuredClone({ ...record, cutover: batch?.cutover_at ?? record.cutover });
  }
  return {
    getRecord,
    workspaceRecords: (userId) =>
      [...records.keys()]
        .map(getRecord)
        .filter(
          (r) =>
            r?.item.workspace_id &&
            !r.item.is_deleted &&
            (userId == null || r.item.owner_user_id === String(userId)),
        ),
    visible: () => [...records.keys()].map(getRecord).filter(Boolean),
    nextBoundary(root, after) {
      return [...records.values()]
        .filter((r) => r.segment?.root_id === root && r.segment.boundary_date > after)
        .map((r) => r.segment.boundary_date)
        .sort()[0];
    },
    async checkWorkspace() {
      return true;
    },
    findAlias(key) {
      for (const record of records.values()) {
        if (record.occurrences.some((row) => row.occurrence_key === key)) return record.item.item_id;
      }
      return null;
    },
    put(record, create = false) {
      const id = record.item.item_id;
      if (records.has(id) === create) throw new Error("事项写入冲突");
      records.set(id, structuredClone(record));
    },
    getOperation: (actor, id) => operations.get(actor + "/" + id),
    log(operation) {
      const key = operation.actor_user_id + "/" + operation.request_id;
      if (operations.has(key)) throw new Error("操作已提交");
      operations.set(key, structuredClone(operation));
    },
  };
}

export function sqlAgendaActions(connection, rows) {
  const lockedInstances = new Map();
  const read = (sql, params) => rows(connection, sql, params);
  async function load(condition, params, lock = false) {
    const suffix = lock ? " FOR UPDATE" : "";
    const items = await read(
      `SELECT i.*, COALESCE(b.cutover_at,original.cutover_at) AS cutover_at, COALESCE(r.source_key,legacy.source_key) AS legacyKey, s.root_id, s.parent_id, s.boundary_date
      FROM agenda_items i LEFT JOIN agenda_refs r ON r.item_id=i.item_id
      LEFT JOIN agenda_legacy_links legacy ON legacy.item_id=i.item_id
      LEFT JOIN agenda_batches b ON b.batch_id=r.batch_id
      LEFT JOIN agenda_segments s ON s.item_id=i.item_id LEFT JOIN agenda_refs ancestor ON ancestor.item_id=s.root_id LEFT JOIN agenda_batches original ON original.batch_id=ancestor.batch_id
      WHERE (r.item_id IS NULL OR b.status='active') AND ${condition} ORDER BY i.item_id${suffix}`,
      params,
    );
    const map = new Map();
    for (const { cutover_at, legacyKey, root_id, parent_id, boundary_date, ...item } of items) {
      const segment = root_id ? { item_id: item.item_id, root_id, parent_id, boundary_date } : null;
      map.set(item.item_id, { item, legacyKey, cutover: cutover_at, segment, occurrences: [] });
    }
    const ids = [...map.keys()];
    if (!ids.length) return [];
    for (const reminder of await read("SELECT * FROM agenda_reminders WHERE item_id IN (?)" + suffix, [
      ids,
    ])) {
      map.get(reminder.item_id).reminder = reminder;
    }
    for (const row of await read(
      "SELECT * FROM agenda_occurrences WHERE item_id IN (?) ORDER BY original_key" + suffix,
      [ids],
    )) {
      if (typeof row.override_payload === "string") row.override_payload = JSON.parse(row.override_payload);
      map.get(row.item_id).occurrences.push(row);
    }
    if (lock)
      for (const [id, record] of map) {
        lockedInstances.set(
          id,
          new Map(record.occurrences.map((row) => [row.original_key, structuredClone(row)])),
        );
      }
    return [...map.values()];
  }
  return {
    async getRecord(id, lock = false) {
      return (await load("i.item_id=?", [id], lock))[0];
    },
    workspaceRecords(userId, from, to) {
      return load(
        `i.is_deleted=0 AND i.workspace_id IS NOT NULL AND i.visibility IN ('personal','shared')
        AND (? IS NULL OR i.owner_user_id=?) AND ((i.item_date<=? AND (i.repeat_type<>'none' OR i.item_date>=?))
        OR EXISTS(SELECT 1 FROM agenda_occurrences o WHERE o.item_id=i.item_id AND DATE(o.actual_start) BETWEEN ? AND ?))`,
        [userId, userId, to, from, from, to],
      );
    },
    visible(access, from, to) {
      return load(
        `i.is_deleted=0 AND ((i.visibility='private' AND i.owner_user_id=?) OR i.workspace_id=?)
        AND ((i.item_date<=? AND (i.item_date>=? OR i.end_at>? OR
          (i.repeat_type<>'none' AND (i.repeat_until IS NULL OR i.repeat_until>=? OR i.end_at IS NOT NULL))))
          OR EXISTS (SELECT 1 FROM agenda_occurrences o WHERE o.item_id=i.item_id
          AND DATE(o.actual_start)<=? AND o.actual_end>?))`,
        [
          access.events ? access.userId : null,
          access.workspace?.workspaceId ?? null,
          to,
          from,
          from,
          from,
          to,
          from,
        ],
      );
    },
    async nextBoundary(root, after) {
      const [next] = await read(
        "SELECT boundary_date FROM agenda_segments WHERE root_id=? AND boundary_date>? ORDER BY boundary_date LIMIT 1 FOR UPDATE",
        [root, after],
      );
      return next?.boundary_date;
    },
    async checkWorkspace(userId, workspace, write) {
      const [row] = await read(
        `SELECT m.member_role FROM personal_todo_workspaces w
        JOIN personal_todo_workspace_members m ON m.workspace_id=w.id AND m.user_id=? AND m.is_active=1
        WHERE w.id=? AND w.owner_user_id=? AND w.workspace_type=? AND w.status='active' FOR SHARE`,
        [userId, workspace.workspaceId, workspace.ownerUserId, workspace.visibility],
      );
      return !!row && (!write || ["owner", "editor"].includes(row.member_role));
    },
    async findAlias(key) {
      const [result] = await read("SELECT item_id FROM agenda_occurrences WHERE occurrence_key=?", [key]);
      return result?.item_id;
    },
    async put({ item, occurrences, reminder, segment, legacyKey }, create = false) {
      if (create) {
        await connection.query("INSERT INTO agenda_items SET ?", [item]);
        if (legacyKey)
          await connection.query("INSERT INTO agenda_legacy_links (source_key,item_id) VALUES (?,?)", [
            legacyKey,
            item.item_id,
          ]);
        if (segment) await connection.query("INSERT INTO agenda_segments SET ?", [segment]);
        await connection.query("INSERT INTO agenda_reminders SET ?", [reminder]);
      } else {
        await connection.query("UPDATE agenda_items SET ? WHERE item_id=?", [item, item.item_id]);
        await connection.query("UPDATE agenda_reminders SET ? WHERE item_id=?", [reminder, item.item_id]);
        // 只释放拆分移交的实例键，普通编辑不重写整个系列的历史状态。
        const remaining = new Set(occurrences.map((r) => r.original_key));
        const transferred = [...lockedInstances.get(item.item_id).keys()].filter(
          (key) => !remaining.has(key),
        );
        if (transferred.length)
          await connection.query("DELETE FROM agenda_occurrences WHERE item_id=? AND original_key IN (?)", [
            item.item_id,
            transferred,
          ]);
      }
      for (const row of occurrences) {
        const old = lockedInstances.get(item.item_id)?.get(row.original_key);
        if (old && isDeepStrictEqual(old, row)) continue;
        const values = {
          ...row,
          override_payload: row.override_payload === null ? null : JSON.stringify(row.override_payload),
        };
        if (old)
          await connection.query("UPDATE agenda_occurrences SET ? WHERE item_id=? AND original_key=?", [
            values,
            item.item_id,
            row.original_key,
          ]);
        else await connection.query("INSERT INTO agenda_occurrences SET ?", [values]);
      }
    },
    async getOperation(actor, id) {
      const [row] = await read(
        "SELECT * FROM agenda_operations WHERE actor_user_id=? AND request_id=? FOR UPDATE",
        [actor, id],
      );
      if (typeof row?.result_json === "string") row.result_json = JSON.parse(row.result_json);
      return row;
    },
    async log(operation) {
      await connection.query("INSERT INTO agenda_operations SET ?", [
        {
          ...operation,
          result_json: JSON.stringify(operation.result_json),
        },
      ]);
    },
  };
}
