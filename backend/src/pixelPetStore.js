import { petError } from "../../shared/pixelPetRules.mjs";
const copy = value => structuredClone(value);
const decode = value => typeof value === "string" ? JSON.parse(value) : value;
const empty = () => ({ pet: null, pets: [], collectionVersion: 0, firstPetId: null, events: [], receipts: [] });
const defaultPet = state => state.pets.find(p => p.stage !== "adult") || state.pets.at(-1) || null;
function normalize(state) {
  if (!Array.isArray(state.pets)) state.pets = state.pet ? [{...state.pet, adoptionNo: 1}] : [];
  state.collectionVersion ??= state.pets.length;
  state.firstPetId ??= state.pets[0]?.id || null;
  state.pet = defaultPet(state);return state;
}
const isCare = event => event.category === "care";
function userId(value) {
  const id = Number(typeof value === "object" ? value?.id : value);
  if (!Number.isSafeInteger(id) || id < 1) throw petError("账户已失效，请重新登录。", 401, "owner_missing");
  return id;
}
export function isPetManager(user) {
  return String(user?.username || "").trim().toUpperCase() === "MAMA" && user?.role === "super_admin" && user.status === "active" && user.roleStatus === "active";
}
function targetUserId(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw petError("用户编号不正确。", 400, "invalid_input");
  return id;
}
function account(value) {
  const id = userId(value);
  return { id, username: `user-${id}`, displayName: `用户${id}`, role: "user", status: "active", roleStatus: "active", hasPetAccess: true, ...(typeof value === "object" ? value : {}) };
}
function active(user) { return user?.status === "active" && user.roleStatus === "active"; }
function permitted(user) { return active(user) && user.hasPetAccess !== false; }
function context(actor, owner, relation, memberCount) {
  if (!permitted(actor)) throw petError("当前账号没有宠物小屋权限。", 403, "pet_access_denied");
  const shared = String(owner.username).toUpperCase() === "MAMA";
  if (shared && (!isPetManager(owner) || !active(owner))) throw petError("共同小屋暂不可用，请联系 MAMA。", 503, "shared_owner_unavailable");
  const manager = actor.id === owner.id;
  return { actorUserId: actor.id, ownerUserId: owner.id, scopeKey: `${shared ? 'shared' : 'personal'}:${owner.id}`,
    membershipVersion: Number(relation?.membershipVersion || 0), isShared: shared, memberCount,
    ownerName: owner.displayName || owner.username, memberRole: manager ? "owner" : "caregiver",
    capabilities: { canView: true, canCare: true, canAdopt: manager, canRename: manager } };
}
function expectedScope(ctx, options) {
  if (options.scopeKey !== undefined && (options.scopeKey !== ctx.scopeKey || options.membershipVersion !== ctx.membershipVersion)) {
    throw petError("共享关系已更新，请重新同步当前小屋。", 409, "context_changed");
  }
}
function page(events, options) {
  const list = events.filter(event => event.petId === options.petId && (options.category === "care" ? isCare(event) : !isCare(event)) && (!options.before || event.sequenceId < options.before)).sort((a,b) => b.sequenceId-a.sequenceId);
  const items = list.slice(0, options.limit);
  return { items, nextCursor: list.length > options.limit ? items.at(-1).sequenceId : null };
}
export class MemoryPixelPetStore {
  constructor({ accounts = [] } = {}) {
    this.users = new Map(); this.locks = new Map(); this.accounts = new Map(); this.members = new Map();
    this.authoritativeAccounts = accounts.length > 0;
    for (const item of accounts) this.accounts.set(Number(item.id), account(item));
  }
  setAccounts(items) { this.accounts = new Map(items.map(item => [Number(item.id), account(item)])); this.authoritativeAccounts = true; }
  actor(value) {
    const id = userId(value);
    if (!this.accounts.has(id) && !this.authoritativeAccounts) this.accounts.set(id, account(value));
    const user = this.accounts.get(id);
    if (!active(user)) throw petError("账户已失效，请重新登录。", 401, "owner_missing");
    return user;
  }
  resolve(value) {
    const actor = this.actor(value);
    const relation = this.members.get(actor.id);
    const owner = relation?.enabled ? this.accounts.get(relation.ownerUserId) : actor;
    if (!owner) throw petError("共同小屋暂不可用，请联系 MAMA。", 503, "shared_owner_unavailable");
    const count = String(owner.username).toUpperCase() === "MAMA" ? 1 + [...this.members.values()].filter(row => row.ownerUserId === owner.id && row.enabled && permitted(this.accounts.get(row.userId))).length : 1;
    return context(actor, owner, isPetManager(actor) ? null : relation, count);
  }
  async locked(ids, action) {
    const sorted = [...new Set(ids)].sort((a,b) => a-b);
    const lockOne = async index => {
      if (index === sorted.length) return action();
      const id = sorted[index]; const previous = this.locks.get(id) || Promise.resolve();
      let release; const lock = new Promise(resolve => { release = resolve; }); this.locks.set(id, lock);
      await previous;
      try { return await lockOne(index+1); } finally { release(); if(this.locks.get(id)===lock) this.locks.delete(id); }
    };
    return lockOne(0);
  }
  async transaction(id, action) {
    id = userId(id);
    return this.locked([id], async () => {
      const state = normalize(copy(this.users.get(id) || empty())); const result = await action(state);
      state.pet = defaultPet(state);
      this.users.set(id, copy(state)); return copy(result);
    });
  }
  async withContext(actor, action, options = {}) {
    const before = this.resolve(actor);
    return this.transaction(before.ownerUserId, state => {
      const current = this.resolve(actor);
      if (current.ownerUserId !== before.ownerUserId) throw petError("小屋已切换，请重新同步。", 409, "context_changed");
      expectedScope(current, options);
      const target = options.petId ? state.pets.find(p=>p.id===options.petId) : defaultPet(state);
      if(options.petId&&!target) throw petError("找不到这位小伙伴，请重新同步。",404,"pet_missing");
      return action(state, current, options.history ? page(state.events, {...options.history,petId:target?.id}) : null);
    });
  }
  async listSharing(actor) {
    const owner = this.actor(actor);
    if (!isPetManager(owner)) throw petError("只有 MAMA 可以配置宠物共享。", 403, "sharing_forbidden");
    return [...this.accounts.values()].filter(user => String(user.username).toUpperCase() !== "MAMA").map(user => {
      const row = this.members.get(user.id);
      return { userId: user.id, username: user.username, displayName: user.displayName, role: user.role, status: user.status,
        hasPetAccess: permitted(user), shared: !!row?.enabled, membershipVersion: row?.membershipVersion || 0,
        personalPetName: this.users.get(user.id)?.pet?.name || null, personalPetCount: this.users.get(user.id)?.pets?.length || (this.users.get(user.id)?.pet ? 1 : 0) };
    });
  }
  async setSharedMember(actor, targetId, settings) {
    const ownerId = userId(actor); targetId = targetUserId(targetId);
    return this.locked([ownerId, targetId], async () => {
      const owner = this.actor(actor); const target = this.accounts.get(targetId);
      if (!isPetManager(owner)) throw petError("只有 MAMA 可以配置宠物共享。", 403, "sharing_forbidden");
      if (!target || String(target.username).toUpperCase() === "MAMA") throw petError("可配置用户不存在。", 404);
      if (settings.enabled && !permitted(target)) throw petError("请先启用账号并开通宠物小屋菜单权限。", 400);
      const previous = this.members.get(targetId);
      if ((previous?.membershipVersion || 0) !== settings.expectedMembershipVersion) throw petError("共享配置已更新，请刷新后重试。", 409, "sharing_version_conflict");
      const row = { userId: targetId, ownerUserId: ownerId, enabled: settings.enabled, membershipVersion: (previous?.membershipVersion || 0)+1 };
      this.members.set(targetId, row);
      return { ...row, shared: row.enabled };
    });
  }
}
// All schemas are installed with explicit SQL scripts; this store never executes DDL.
export class MySqlPixelPetStore {
  constructor(pool) { this.pool = pool; }
  async sqlTransaction(action) {
    const connection = await this.pool.getConnection();
    try {
      await connection.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
      await connection.beginTransaction(); const result = await action(connection); await connection.commit(); return result;
    } catch(error) {
      await connection.rollback();
      if ((error.code === "ER_NO_SUCH_TABLE" && String(error.sql||"").includes("pet_instances")) || (error.code === "ER_BAD_FIELD_ERROR" && String(error.sql||"").includes("collection_version"))) {
        throw petError("多宠物存档尚未升级，请联系管理员执行 pixel-pet-multi.sql。",503,"pet_multi_schema_missing");
      }
      if (error.code === "ER_NO_SUCH_TABLE") {
        const sharing = String(error.sql || "").includes("pet_shared_members");
        throw petError(sharing ? "宠物共享尚未初始化，请联系管理员完成升级。" : "宠物小屋尚未完成初始化，请联系管理员。", 503, sharing ? "pet_sharing_schema_missing" : "pet_schema_missing");
      }
      throw error;
    } finally { connection.release(); }
  }
  async lockUsers(connection, ids, missingTarget = null) {
    for (const id of [...new Set(ids)].sort((a,b)=>a-b)) {
      const [rows] = await connection.query("SELECT id FROM users WHERE id = ? FOR UPDATE", [id]);
      if (!rows.length) throw id === missingTarget ? petError("可配置用户不存在。", 404, "target_missing") : petError("账户已失效，请重新登录。", 401, "owner_missing");
    }
  }
  async sqlAccount(connection, id) {
    const [rows] = await connection.query(`SELECT u.id, u.username, u.display_name AS displayName, u.role, u.status,
      r.status AS roleStatus, (u.role = 'super_admin' OR EXISTS (SELECT 1 FROM role_menu_permissions p WHERE p.role_key=u.role AND p.menu_key='pixel-pet' AND p.can_access=1)) AS hasPetAccess
      FROM users u LEFT JOIN roles r ON r.role_key=u.role WHERE u.id=?`, [id]);
    if (!rows.length) throw petError("账户已失效，请重新登录。", 401, "owner_missing");
    return { ...rows[0], id: Number(rows[0].id), hasPetAccess: !!rows[0].hasPetAccess };
  }
  async resolve(connection, value) {
    const actor = await this.sqlAccount(connection, userId(value));
    const [rows] = await connection.query("SELECT owner_user_id, is_active, membership_version FROM pet_shared_members WHERE user_id=? ORDER BY updated_at DESC LIMIT 1", [actor.id]);
    const row = rows[0];
    const relation = row ? { ownerUserId: Number(row.owner_user_id), enabled: !!row.is_active, membershipVersion: Number(row.membership_version) } : null;
    const owner = relation?.enabled ? await this.sqlAccount(connection, relation.ownerUserId) : actor;
    let memberCount = 1;
    if (String(owner.username).toUpperCase() === "MAMA") {
      const [counts] = await connection.query(`SELECT COUNT(*) AS total FROM pet_shared_members m JOIN users u ON u.id=m.user_id
        JOIN roles r ON r.role_key=u.role AND r.status='active' WHERE m.owner_user_id=? AND m.is_active=1 AND u.status='active'
        AND (u.role='super_admin' OR EXISTS(SELECT 1 FROM role_menu_permissions p WHERE p.role_key=u.role AND p.menu_key='pixel-pet' AND p.can_access=1))`, [owner.id]);
      memberCount += Number(counts[0]?.total || 0);
    }
    return context(actor, owner, isPetManager(actor) ? null : relation, memberCount);
  }
  async load(connection, id, options) {
    const [profiles] = await connection.query("SELECT pet_id,collection_version FROM pet_profiles WHERE user_id = ?", [id]);
    const [instances] = await connection.query("SELECT pet_json,adoption_no FROM pet_instances WHERE owner_user_id=? ORDER BY adoption_no", [id]);
    if(profiles.length&&!instances.length) throw petError("原宠物存档尚未迁移，请联系管理员重新检查 pixel-pet-multi.sql。",503,"pet_multi_migration_required");
    const pets=instances.map(row=>({...decode(row.pet_json),adoptionNo:Number(row.adoption_no)}));
    const [receipts] = options.requestId ? await connection.query("SELECT receipt_json FROM pet_action_receipts WHERE user_id = ? AND request_id = ?", [id,options.requestId]) : [[]];
    const receipt=receipts.length?decode(receipts[0].receipt_json):null;
    const state={pets,collectionVersion:Number(profiles[0]?.collection_version||0),firstPetId:profiles[0]?.pet_id||null,events:[],receipts:receipts.map(row=>decode(row.receipt_json))};
    const targetId=options.petId||receipt?.createdPetId||receipt?.targetPetId||(receipt?state.firstPetId:null)||defaultPet(state)?.id;
    if(targetId&&!pets.some(p=>p.id===targetId)) throw petError("找不到这位小伙伴，请重新同步。",404,"pet_missing");
    const category = "COALESCE(JSON_UNQUOTE(JSON_EXTRACT(event_json, '$.category')), 'growth')";
    let eventRows=[];let history=null;
    if (options.history) {
      const h=options.history;
      const [rows]=await connection.query(`SELECT sequence_id,event_json FROM pet_events WHERE user_id=? AND pet_id=? AND ${category}=? ${h.before?'AND sequence_id < ?':''} ORDER BY sequence_id DESC LIMIT ?`,[id,targetId||null,h.category,...(h.before?[h.before]:[]),h.limit+1]);
      eventRows=rows;const items=rows.slice(0,h.limit).map(row=>({...decode(row.event_json),sequenceId:Number(row.sequence_id)}));
      history={items,nextCursor:rows.length>h.limit?items.at(-1).sequenceId:null};
    } else if(targetId) {
      const [growth]=await connection.query(`SELECT sequence_id,event_json FROM pet_events WHERE user_id=? AND pet_id=? AND ${category}<>'care' ORDER BY sequence_id DESC LIMIT 40`,[id,targetId]);
      const [care]=await connection.query(`SELECT sequence_id,event_json FROM pet_events WHERE user_id=? AND pet_id=? AND ${category}='care' ORDER BY sequence_id DESC LIMIT 1`,[id,targetId]);
      eventRows=[...growth,...care];
    }
    state.events=eventRows.map(row=>({...decode(row.event_json),sequenceId:Number(row.sequence_id)})).sort((a,b)=>a.sequenceId-b.sequenceId);
    state.pet=pets.find(p=>p.id===targetId)||null;return {state,history};
  }
  async save(connection, id, state, before) {
    if(!before.pets.length&&state.pets.length) {
      const first=state.pets[0];
      await connection.query("INSERT INTO pet_profiles (user_id,pet_id,pet_json,collection_version) VALUES (?,?,?,?)",[id,first.id,JSON.stringify(first),state.collectionVersion]);
    } else if(state.collectionVersion!==before.collectionVersion) {
      await connection.query("UPDATE pet_profiles SET collection_version=? WHERE user_id=?",[state.collectionVersion,id]);
    }
    const previous=new Map(before.pets.map(p=>[p.id,p]));
    for(const pet of state.pets) if(JSON.stringify(pet)!==JSON.stringify(previous.get(pet.id))) {
      await connection.query("INSERT INTO pet_instances (pet_id,owner_user_id,adoption_no,stage,pet_json) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE stage=VALUES(stage),pet_json=VALUES(pet_json)",[pet.id,id,pet.adoptionNo,pet.stage,JSON.stringify(pet)]);
    }
    const events=new Set(before.events.map(event=>event.id));
    for(const event of state.events) if(!events.has(event.id)) {
      const {sequenceId,...payload}=event;
      const [result]=await connection.query("INSERT INTO pet_events (user_id,pet_id,event_id,event_json) VALUES (?,?,?,?)",[id,event.petId,event.id,JSON.stringify(payload)]);
      event.sequenceId=Number(result.insertId);
    }
    const receipts=new Set(before.receipts.map(receipt=>receipt.id));
    for(const receipt of state.receipts) if(!receipts.has(receipt.id)) await connection.query("INSERT INTO pet_action_receipts (user_id,request_id,receipt_json) VALUES (?,?,?)",[id,receipt.id,JSON.stringify(receipt)]);
  }
  async transaction(id, action) {
    id=userId(id);
    return this.sqlTransaction(async connection => {
      await this.lockUsers(connection,[id]); const { state }=await this.load(connection,id,{}); const before=copy(state);
      const result=await action(state); await this.save(connection,id,state,before); return result;
    });
  }
  async withContext(actor, action, options={}) {
    return this.sqlTransaction(async connection => {
      const beforeContext=await this.resolve(connection,actor); await this.lockUsers(connection,[beforeContext.ownerUserId]);
      const current=await this.resolve(connection,actor);
      if(current.ownerUserId!==beforeContext.ownerUserId) throw petError("小屋已切换，请重新同步。",409,"context_changed");
      expectedScope(current,options);
      const {state,history}=await this.load(connection,current.ownerUserId,options); const before=copy(state);
      const result=await action(state,current,history); await this.save(connection,current.ownerUserId,state,before); return result;
    });
  }
  async listSharing(actor) {
    return this.sqlTransaction(async connection => {
      const manager=await this.sqlAccount(connection,userId(actor)); if(!isPetManager(manager)) throw petError("只有 MAMA 可以配置宠物共享。",403,"sharing_forbidden");
      const [rows]=await connection.query(`SELECT u.id AS userId,u.username,u.display_name AS displayName,u.role,u.status,
        (r.status='active' AND (u.role='super_admin' OR EXISTS(SELECT 1 FROM role_menu_permissions p WHERE p.role_key=u.role AND p.menu_key='pixel-pet' AND p.can_access=1))) AS hasPetAccess,
        m.is_active AS shared,m.membership_version AS membershipVersion,
        (SELECT COUNT(*) FROM pet_instances pi WHERE pi.owner_user_id=u.id) AS personalPetCount,
        (SELECT JSON_UNQUOTE(JSON_EXTRACT(pi.pet_json,'$.name')) FROM pet_instances pi WHERE pi.owner_user_id=u.id ORDER BY (pi.stage<>'adult') DESC,pi.adoption_no DESC LIMIT 1) AS personalPetName
        FROM users u LEFT JOIN roles r ON r.role_key=u.role LEFT JOIN pet_shared_members m ON m.user_id=u.id AND m.owner_user_id=?
        WHERE UPPER(u.username)<>'MAMA' ORDER BY u.id`, [manager.id]);
      return rows.map(row=>({...row,userId:Number(row.userId),hasPetAccess:!!row.hasPetAccess,shared:!!row.shared,membershipVersion:Number(row.membershipVersion||0),personalPetCount:Number(row.personalPetCount||0)}));
    });
  }
  async setSharedMember(actor,targetId,settings) {
    targetId=targetUserId(targetId);
    return this.sqlTransaction(async connection => {
      await this.lockUsers(connection,[userId(actor),targetId],targetId);
      const manager=await this.sqlAccount(connection,userId(actor)); const target=await this.sqlAccount(connection,targetId);
      if(!isPetManager(manager)) throw petError("只有 MAMA 可以配置宠物共享。",403,"sharing_forbidden");
      if(String(target.username).toUpperCase()==='MAMA') throw petError("可配置用户不存在。",404);
      if(settings.enabled&&!permitted(target)) throw petError("请先启用账号并开通宠物小屋菜单权限。",400);
      const [rows]=await connection.query("SELECT membership_version FROM pet_shared_members WHERE owner_user_id=? AND user_id=?",[manager.id,targetId]);
      const version=Number(rows[0]?.membership_version||0);
      if(version!==settings.expectedMembershipVersion) throw petError("共享配置已更新，请刷新后重试。",409,"sharing_version_conflict");
      await connection.query(`INSERT INTO pet_shared_members (owner_user_id,user_id,is_active,membership_version,updated_by_user_id) VALUES (?,?,?,?,?)
        ON DUPLICATE KEY UPDATE is_active=VALUES(is_active),membership_version=VALUES(membership_version),updated_by_user_id=VALUES(updated_by_user_id)`, [manager.id,targetId,settings.enabled?1:0,version+1,manager.id]);
      return { userId:targetId,shared:settings.enabled,membershipVersion:version+1 };
    });
  }
}