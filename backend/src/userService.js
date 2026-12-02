import crypto from "node:crypto";
import { promisify } from "node:util";
import { isDynamicTokenValid } from "./dynamicToken.js";
import { DEFAULT_USER_MENU_KEYS, MENU_KEYS, SIDEBAR_PET_IDS, normalizeRoleKey, validateRoleKey } from "./roleService.js";

const pbkdf2 = promisify(crypto.pbkdf2);

export const DEFAULT_SUPER_ADMIN_USERNAME = "MAMA";
export const USER_ROLES = ["super_admin", "user"];
export const USER_STATUSES = ["active", "disabled"];
export const USER_AUTH_TYPES = ["dynamic", "password"];

const PASSWORD_ITERATIONS = 120000;
const PASSWORD_KEY_LENGTH = 32;
const PASSWORD_DIGEST = "sha256";

export function normalizeUsername(value) {
  return String(value || DEFAULT_SUPER_ADMIN_USERNAME).trim();
}

export function isDefaultSuperAdmin(username) {
  return normalizeUsername(username).toUpperCase() === DEFAULT_SUPER_ADMIN_USERNAME;
}

export function normalizeRole(value) {
  const roleKey = normalizeRoleKey(value);
  return validateRoleKey(roleKey) ? "user" : roleKey;
}

export function normalizeStatus(value) {
  return USER_STATUSES.includes(value) ? value : "active";
}

export function getUserPermissions(user) {
  const isSuperAdmin = user?.role === "super_admin";
  return {
    canManageUsers: isSuperAdmin,
    canManageRoles: isSuperAdmin,
    canManageMenuPermissions: isSuperAdmin,
    showSidebarPet: true,
    sidebarPetIds: [...SIDEBAR_PET_IDS],
    menuKeys: isSuperAdmin ? [...MENU_KEYS] : [...DEFAULT_USER_MENU_KEYS]
  };
}

export function toPublicUser(user) {
  if (!user) {
    return null;
  }

  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName || user.username,
    role: user.role,
    roleName: user.role === "super_admin" ? "超级管理员" : "普通用户",
    roleStatus: "active",
    status: user.status,
    authType: user.authType,
    permissions: getUserPermissions(user),
    event1Date: user.event1Date ?? null,
    event1Title: user.event1Title ?? null,
    event2Date: user.event2Date ?? null,
    event2Title: user.event2Title ?? null,
    createdAt: user.createdAt ?? null,
    updatedAt: user.updatedAt ?? null
  };
}

export function validateUsername(username) {
  const value = normalizeUsername(username);

  if (!/^[A-Za-z0-9_.@-]{2,32}$/.test(value)) {
    return "账号需为 2-32 位字母、数字、下划线、点、@ 或短横线。";
  }

  return "";
}

export function validatePassword(password) {
  const value = String(password || "");

  if (value.length < 6 || value.length > 72) {
    return "密码长度需为 6-72 位。";
  }

  return "";
}

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("base64url");
  const hash = await pbkdf2(
    String(password),
    salt,
    PASSWORD_ITERATIONS,
    PASSWORD_KEY_LENGTH,
    PASSWORD_DIGEST
  );

  return {
    passwordHash: hash.toString("base64"),
    passwordSalt: salt,
    passwordIterations: PASSWORD_ITERATIONS
  };
}

export async function verifyPassword(password, user) {
  if (!user?.passwordHash || !user?.passwordSalt || !user?.passwordIterations) {
    return false;
  }

  const expected = Buffer.from(user.passwordHash, "base64");
  const actual = await pbkdf2(
    String(password || ""),
    user.passwordSalt,
    Number(user.passwordIterations),
    expected.length,
    PASSWORD_DIGEST
  );

  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

export class MemoryUserStore {
  constructor(options = {}) {
    const defaultSuperAdminPasswordFields = options.defaultSuperAdminPasswordFields ?? {};
    this.users = new Map();
    this.nextId = 1;
    const now = new Date();
    this.users.set(this.nextId, {
      id: this.nextId,
      username: DEFAULT_SUPER_ADMIN_USERNAME,
      displayName: DEFAULT_SUPER_ADMIN_USERNAME,
      role: "super_admin",
      status: "active",
      authType: "dynamic",
      passwordHash: defaultSuperAdminPasswordFields.passwordHash ?? null,
      passwordSalt: defaultSuperAdminPasswordFields.passwordSalt ?? null,
      passwordIterations: defaultSuperAdminPasswordFields.passwordIterations ?? null,
      stockHoldings: {},
      fundHoldings: {},
      createdAt: now,
      updatedAt: now
    });
    this.nextId += 1;
  }

  async ensureDefaultSuperAdmin() {
    return this.findByUsername(DEFAULT_SUPER_ADMIN_USERNAME);
  }

  async findByUsername(username) {
    const key = normalizeUsername(username).toLowerCase();
    return [...this.users.values()].find((user) => user.username.toLowerCase() === key) ?? null;
  }

  async findById(id) {
    return this.users.get(Number(id)) ?? null;
  }

  async list() {
    return [...this.users.values()].sort((left, right) => left.id - right.id);
  }

  async create(user) {
    const now = new Date();
    const saved = {
      id: this.nextId,
      username: user.username,
      displayName: user.displayName || user.username,
      role: normalizeRole(user.role),
      status: normalizeStatus(user.status),
      authType: user.authType || "password",
      passwordHash: user.passwordHash ?? null,
      passwordSalt: user.passwordSalt ?? null,
      passwordIterations: user.passwordIterations ?? null,
      stockHoldings: cloneHoldings(user.stockHoldings),
      fundHoldings: cloneHoldings(user.fundHoldings),
      event1Date: user.event1Date ?? null,
      event1Title: user.event1Title ?? null,
      event2Date: user.event2Date ?? null,
      event2Title: user.event2Title ?? null,
      createdAt: now,
      updatedAt: now
    };
    this.users.set(saved.id, saved);
    this.nextId += 1;
    return saved;
  }

  async update(id, updates) {
    const current = await this.findById(id);
    if (!current) {
      return null;
    }

    const next = {
      ...current,
      ...updates,
      id: current.id,
      username: updates.username ?? current.username,
      displayName: updates.displayName ?? current.displayName,
      role: updates.role ? normalizeRole(updates.role) : current.role,
      status: updates.status ? normalizeStatus(updates.status) : current.status,
      updatedAt: new Date()
    };
    this.users.set(current.id, next);
    return next;
  }

  async getStockHoldings(id) {
    const user = await this.findById(id);
    if (!user) return null;
    return {
      holdings: cloneHoldings(user.stockHoldings),
      fundHoldings: cloneHoldings(user.fundHoldings)
    };
  }

  async updateStockHoldings(id, holdings, fundHoldings) {
    const current = await this.findById(id);
    if (!current) return null;
    const next = {
      ...current,
      stockHoldings: cloneHoldings(holdings),
      fundHoldings: cloneHoldings(fundHoldings),
      updatedAt: new Date()
    };
    this.users.set(current.id, next);
    return this.getStockHoldings(id);
  }
}

export class MySqlUserStore {
  constructor(pool) {
    this.pool = pool;
    this.readyPromise = null;
  }

  async ensureDefaultSuperAdmin() {
    if (!this.readyPromise) {
      this.readyPromise = this.ensureTables();
    }
    return this.readyPromise;
  }

  async ensureTables() {
    await this.pool.execute(`
      CREATE TABLE IF NOT EXISTS users (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        username VARCHAR(32) NOT NULL,
        display_name VARCHAR(64) NOT NULL,
        role VARCHAR(32) NOT NULL DEFAULT 'user',
        status ENUM('active', 'disabled') NOT NULL DEFAULT 'active',
        auth_type ENUM('dynamic', 'password') NOT NULL DEFAULT 'password',
        stock_holdings JSON NULL,
        fund_holdings JSON NULL,
        password_hash VARCHAR(255) NULL,
        password_salt VARCHAR(64) NULL,
        password_iterations INT NULL,
        event1_date DATE NULL,
        event1_title VARCHAR(64) NULL,
        event2_date DATE NULL,
        event2_title VARCHAR(64) NULL,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        UNIQUE KEY uk_users_username (username),
        INDEX idx_users_role (role),
        INDEX idx_users_status (status)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);

    await this.pool.execute("ALTER TABLE users MODIFY role VARCHAR(32) NOT NULL DEFAULT 'user'");

    const columnsToAdd = [
      { name: "event1_date", definition: "DATE NULL AFTER auth_type" },
      { name: "event1_title", definition: "VARCHAR(64) NULL AFTER event1_date" },
      { name: "event2_date", definition: "DATE NULL AFTER event1_title" },
      { name: "event2_title", definition: "VARCHAR(64) NULL AFTER event2_date" },
      { name: "weather_lat", definition: "DECIMAL(10, 6) NULL AFTER event2_title" },
      { name: "weather_lng", definition: "DECIMAL(10, 6) NULL AFTER weather_lat" },
      { name: "weather_city_name", definition: "VARCHAR(128) NULL AFTER weather_lng" },
      { name: "weather_admin1", definition: "VARCHAR(128) NULL AFTER weather_city_name" },
      { name: "weather_country", definition: "VARCHAR(128) NULL AFTER weather_admin1" },
      { name: "stock_holdings", definition: "JSON NULL AFTER weather_country" },
      { name: "fund_holdings", definition: "JSON NULL AFTER stock_holdings" }
    ];
    for (const col of columnsToAdd) {
      try {
        const [cols] = await this.pool.execute(`SHOW COLUMNS FROM users LIKE '${col.name}'`);
        if (cols.length === 0) {
          await this.pool.execute(`ALTER TABLE users ADD COLUMN ${col.name} ${col.definition}`);
        }
      } catch (e) {
        console.error(`Failed to add column ${col.name} in ensureTables:`, e);
      }
    }

    await this.pool.execute(
      `INSERT INTO users
        (username, display_name, role, status, auth_type, created_at, updated_at)
       VALUES
        (:username, :displayName, 'super_admin', 'active', 'dynamic', NOW(3), NOW(3))
       ON DUPLICATE KEY UPDATE
        display_name = VALUES(display_name),
        role = 'super_admin',
        status = 'active',
        auth_type = 'dynamic',
        updated_at = NOW(3)`,
      {
        username: DEFAULT_SUPER_ADMIN_USERNAME,
        displayName: DEFAULT_SUPER_ADMIN_USERNAME
      }
    );

    return this.findByUsername(DEFAULT_SUPER_ADMIN_USERNAME, { skipEnsure: true });
  }

  async findByUsername(username, options = {}) {
    if (!options.skipEnsure) {
      await this.ensureDefaultSuperAdmin();
    }

    const [rows] = await this.pool.execute(
      `SELECT id, username, display_name, role, status, auth_type,
              password_hash, password_salt, password_iterations,
              DATE_FORMAT(event1_date, '%Y-%m-%d') AS event1_date,
              event1_title,
              DATE_FORMAT(event2_date, '%Y-%m-%d') AS event2_date,
              event2_title,
              weather_lat, weather_lng, weather_city_name, weather_admin1, weather_country,
              created_at, updated_at
         FROM users
        WHERE username = :username
        LIMIT 1`,
      { username: normalizeUsername(username) }
    );

    return rows[0] ? mapUserRow(rows[0]) : null;
  }

  async findById(id) {
    await this.ensureDefaultSuperAdmin();
    const [rows] = await this.pool.execute(
      `SELECT id, username, display_name, role, status, auth_type,
              password_hash, password_salt, password_iterations,
              DATE_FORMAT(event1_date, '%Y-%m-%d') AS event1_date,
              event1_title,
              DATE_FORMAT(event2_date, '%Y-%m-%d') AS event2_date,
              event2_title,
              weather_lat, weather_lng, weather_city_name, weather_admin1, weather_country,
              created_at, updated_at
         FROM users
        WHERE id = :id
        LIMIT 1`,
      { id }
    );

    return rows[0] ? mapUserRow(rows[0]) : null;
  }

  async list() {
    await this.ensureDefaultSuperAdmin();
    const [rows] = await this.pool.execute(
      `SELECT id, username, display_name, role, status, auth_type,
              password_hash, password_salt, password_iterations,
              DATE_FORMAT(event1_date, '%Y-%m-%d') AS event1_date,
              event1_title,
              DATE_FORMAT(event2_date, '%Y-%m-%d') AS event2_date,
              event2_title,
              weather_lat, weather_lng, weather_city_name, weather_admin1, weather_country,
              created_at, updated_at
         FROM users
        ORDER BY id ASC`
    );

    return rows.map(mapUserRow);
  }

  async getStockHoldings(id) {
    await this.ensureDefaultSuperAdmin();
    const [rows] = await this.pool.execute(
      `SELECT stock_holdings, fund_holdings
         FROM users
        WHERE id = :id
        LIMIT 1`,
      { id }
    );
    if (!rows[0]) return null;
    return {
      holdings: parseHoldingsColumn(rows[0].stock_holdings),
      fundHoldings: parseHoldingsColumn(rows[0].fund_holdings)
    };
  }

  async updateStockHoldings(id, holdings, fundHoldings) {
    await this.ensureDefaultSuperAdmin();
    const [result] = await this.pool.execute(
      `UPDATE users
          SET stock_holdings = :stockHoldings,
              fund_holdings = :fundHoldings,
              updated_at = NOW(3)
        WHERE id = :id`,
      {
        id,
        stockHoldings: JSON.stringify(holdings || {}),
        fundHoldings: JSON.stringify(fundHoldings || {})
      }
    );
    if (result.affectedRows === 0) return null;
    return this.getStockHoldings(id);
  }

  async create(user) {
    await this.ensureDefaultSuperAdmin();
    const [result] = await this.pool.execute(
      `INSERT INTO users
        (username, display_name, role, status, auth_type,
         password_hash, password_salt, password_iterations, 
         event1_date, event1_title, event2_date, event2_title, created_at, updated_at)
       VALUES
        (:username, :displayName, :role, :status, :authType,
         :passwordHash, :passwordSalt, :passwordIterations, 
         :event1Date, :event1Title, :event2Date, :event2Title, NOW(3), NOW(3))`,
      {
        username: user.username,
        displayName: user.displayName || user.username,
        role: normalizeRole(user.role),
        status: normalizeStatus(user.status),
        authType: user.authType || "password",
        passwordHash: user.passwordHash ?? null,
        passwordSalt: user.passwordSalt ?? null,
        passwordIterations: user.passwordIterations ?? null,
        event1Date: user.event1Date ?? null,
        event1Title: user.event1Title ?? null,
        event2Date: user.event2Date ?? null,
        event2Title: user.event2Title ?? null
      }
    );

    return this.findById(result.insertId);
  }

  async update(id, updates) {
    await this.ensureDefaultSuperAdmin();
    const current = await this.findById(id);

    if (!current) {
      return null;
    }

    const next = {
      displayName: updates.displayName ?? current.displayName,
      role: updates.role ?? current.role,
      status: updates.status ?? current.status,
      authType: updates.authType ?? current.authType,
      passwordHash: updates.passwordHash !== undefined ? updates.passwordHash : current.passwordHash,
      passwordSalt: updates.passwordSalt !== undefined ? updates.passwordSalt : current.passwordSalt,
      passwordIterations: updates.passwordIterations !== undefined
        ? updates.passwordIterations
        : current.passwordIterations,
      event1Date: updates.event1Date !== undefined ? updates.event1Date : current.event1Date,
      event1Title: updates.event1Title !== undefined ? updates.event1Title : current.event1Title,
      event2Date: updates.event2Date !== undefined ? updates.event2Date : current.event2Date,
      event2Title: updates.event2Title !== undefined ? updates.event2Title : current.event2Title,
      weatherLat: updates.weatherLat !== undefined ? updates.weatherLat : current.weatherLat,
      weatherLng: updates.weatherLng !== undefined ? updates.weatherLng : current.weatherLng,
      weatherCityName: updates.weatherCityName !== undefined ? updates.weatherCityName : current.weatherCityName,
      weatherAdmin1: updates.weatherAdmin1 !== undefined ? updates.weatherAdmin1 : current.weatherAdmin1,
      weatherCountry: updates.weatherCountry !== undefined ? updates.weatherCountry : current.weatherCountry
    };

    await this.pool.execute(
      `UPDATE users
          SET display_name = :displayName,
              role = :role,
              status = :status,
              auth_type = :authType,
              password_hash = :passwordHash,
              password_salt = :passwordSalt,
              password_iterations = :passwordIterations,
              event1_date = :event1Date,
              event1_title = :event1Title,
              event2_date = :event2Date,
              event2_title = :event2Title,
              weather_lat = :weatherLat,
              weather_lng = :weatherLng,
              weather_city_name = :weatherCityName,
              weather_admin1 = :weatherAdmin1,
              weather_country = :weatherCountry,
              updated_at = NOW(3)
        WHERE id = :id`,
      { id, ...next }
    );

    return this.findById(id);
  }
}

export function createUserService({ store, roleService = null }) {
  async function getPublicUser(user) {
    if (roleService) {
      return roleService.getPublicUser(user);
    }

    return toPublicUser(user);
  }

  async function assertAssignableRole(roleKey, options = {}) {
    const normalized = normalizeRoleKey(roleKey);
    const roleError = validateRoleKey(normalized);
    if (roleError) {
      const error = new Error(roleError);
      error.status = 400;
      throw error;
    }

    if (!options.allowSuperAdmin && normalized === "super_admin") {
      const error = new Error("超级管理员身份仅保留给默认 MAMA 用户。");
      error.status = 400;
      throw error;
    }

    if (roleService) {
      const role = await roleService.getRole(normalized);
      if (!role || role.status !== "active") {
        const error = new Error("角色不存在或已停用。");
        error.status = 400;
        throw error;
      }
    }

    return normalized;
  }

  async function authenticate(credentials = {}) {
    await store.ensureDefaultSuperAdmin();
    if (roleService) {
      await roleService.ensureDefaults();
    }
    const username = normalizeUsername(credentials.username);
    const user = await store.findByUsername(username);

    if (!user || user.status !== "active") {
      return {
        ok: false,
        message: "账号不存在或已停用。"
      };
    }

    if (roleService && !(await roleService.roleAllowsLogin(user.role))) {
      return {
        ok: false,
        message: "当前用户角色不存在或已停用。"
      };
    }

    if (user.authType === "dynamic") {
      if (!isDynamicTokenValid(credentials.dynamicToken)) {
        return {
          ok: false,
          message: "动态令牌不正确或已过期。"
        };
      }

      if (!user.passwordHash || !user.passwordSalt || !user.passwordIterations) {
        return {
          ok: false,
          message: "管理员登录密码尚未配置，请先完成密码设置。"
        };
      }

      const matched = await verifyPassword(credentials.password, user);
      if (!matched) {
        return {
          ok: false,
          message: "密码不正确。"
        };
      }

      return { ok: true, user };
    }

    const matched = await verifyPassword(credentials.password, user);
    if (!matched) {
      return {
        ok: false,
        message: "账号或密码不正确。"
      };
    }

    return { ok: true, user };
  }

  async function listUsers() {
    const users = await store.list();
    return Promise.all(users.map(getPublicUser));
  }

  async function createUser(input = {}) {
    const username = normalizeUsername(input.username);
    const usernameError = validateUsername(username);
    if (usernameError) {
      const error = new Error(usernameError);
      error.status = 400;
      throw error;
    }

    if (isDefaultSuperAdmin(username)) {
      const error = new Error("默认超级管理员已存在。");
      error.status = 400;
      throw error;
    }

    if (await store.findByUsername(username)) {
      const error = new Error("账号已存在。");
      error.status = 409;
      throw error;
    }

    const passwordError = validatePassword(input.password);
    if (passwordError) {
      const error = new Error(passwordError);
      error.status = 400;
      throw error;
    }

    const role = await assertAssignableRole(input.role ?? "user");
    const passwordFields = await hashPassword(input.password);
    const saved = await store.create({
      username,
      displayName: String(input.displayName || username).trim().slice(0, 64),
      role,
      status: normalizeStatus(input.status),
      authType: "password",
      ...passwordFields
    });

    return getPublicUser(saved);
  }

  async function updateUser(id, input = {}) {
    const user = await store.findById(id);
    if (!user) {
      const error = new Error("用户不存在。");
      error.status = 404;
      throw error;
    }

    const nextRole = isDefaultSuperAdmin(user.username)
      ? "super_admin"
      : await assertAssignableRole(input.role ?? user.role);

    const updates = {
      displayName: String(input.displayName ?? user.displayName).trim().slice(0, 64),
      role: nextRole,
      status: normalizeStatus(input.status ?? user.status),
      event1Date: input.event1Date !== undefined ? input.event1Date : user.event1Date,
      event1Title: input.event1Title !== undefined ? input.event1Title : user.event1Title,
      event2Date: input.event2Date !== undefined ? input.event2Date : user.event2Date,
      event2Title: input.event2Title !== undefined ? input.event2Title : user.event2Title,
      weatherLat: input.weatherLat !== undefined ? input.weatherLat : user.weatherLat,
      weatherLng: input.weatherLng !== undefined ? input.weatherLng : user.weatherLng,
      weatherCityName: input.weatherCityName !== undefined ? input.weatherCityName : user.weatherCityName,
      weatherAdmin1: input.weatherAdmin1 !== undefined ? input.weatherAdmin1 : user.weatherAdmin1,
      weatherCountry: input.weatherCountry !== undefined ? input.weatherCountry : user.weatherCountry
    };

    if (isDefaultSuperAdmin(user.username)) {
      updates.role = "super_admin";
      updates.status = "active";
      updates.authType = "dynamic";
    }

    if (input.password) {
      const passwordError = validatePassword(input.password);
      if (passwordError) {
        const error = new Error(passwordError);
        error.status = 400;
        throw error;
      }
      Object.assign(updates, await hashPassword(input.password));
      updates.authType = isDefaultSuperAdmin(user.username) ? "dynamic" : "password";
    }

    const saved = await store.update(id, updates);
    return getPublicUser(saved);
  }

  async function disableUser(id) {
    const user = await store.findById(id);
    if (!user) {
      const error = new Error("用户不存在。");
      error.status = 404;
      throw error;
    }

    if (isDefaultSuperAdmin(user.username)) {
      const error = new Error("不能停用默认超级管理员。");
      error.status = 400;
      throw error;
    }

    const saved = await store.update(id, { status: "disabled" });
    return getPublicUser(saved);
  }

  async function validateUserActive(id) {
    const user = await store.findById(id);
    if (!user || user.status !== "active") {
      return null;
    }

    if (roleService) {
      const allowed = await roleService.roleAllowsLogin(user.role);
      if (!allowed) {
        return null;
      }
    }

    return user;
  }

  return {
    authenticate,
    listUsers,
    createUser,
    updateUser,
    disableUser,
    getPublicUser,
    validateUserActive
  };
}

function mapUserRow(row) {
  return {
    id: Number(row.id),
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    status: row.status,
    authType: row.auth_type,
    passwordHash: row.password_hash,
    passwordSalt: row.password_salt,
    passwordIterations: row.password_iterations,
    event1Date: row.event1_date ?? null,
    event1Title: row.event1_title ?? null,
    event2Date: row.event2_date ?? null,
    event2Title: row.event2_title ?? null,
    weatherLat: row.weather_lat !== null && row.weather_lat !== undefined ? Number(row.weather_lat) : null,
    weatherLng: row.weather_lng !== null && row.weather_lng !== undefined ? Number(row.weather_lng) : null,
    weatherCityName: row.weather_city_name ?? null,
    weatherAdmin1: row.weather_admin1 ?? null,
    weatherCountry: row.weather_country ?? null,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at)
  };
}

function cloneHoldings(value) {
  return JSON.parse(JSON.stringify(value && typeof value === "object" ? value : {}));
}

function parseHoldingsColumn(value) {
  if (!value) return {};
  if (typeof value === "object" && !Buffer.isBuffer(value)) {
    return cloneHoldings(value);
  }
  try {
    const parsed = JSON.parse(Buffer.isBuffer(value) ? value.toString("utf8") : String(value));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function toIso(value) {
  if (!value) {
    return null;
  }

  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
