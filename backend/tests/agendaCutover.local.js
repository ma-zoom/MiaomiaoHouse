// 独立演练入口。只接受 mysqld 可执行文件路径，不接受数据库地址、连接串或业务数据目录。
// node backend/tests/agendaCutover.local.js <mysqld绝对路径> [额外构造待办数]
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { cp, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, isAbsolute } from "node:path";
import { createServer } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import mysql from "mysql2/promise";
import { seedCutover, rehearseCutover, verifyRecoveredCutover } from "./agendaCutover.rehearsal.js";

const [, , executable, number = "1000"] = process.argv;
if (!executable || !isAbsolute(executable) || !/^mysqld(\.exe)?$/i.test(basename(executable)))
  throw new Error("请提供独立 MySQL 8.4 的 mysqld 绝对路径");
const extra = Number(number);
if (!Number.isSafeInteger(extra) || extra < 100 || extra > 100000)
  throw new Error("演练额外待办数量应在 100 至 100000 之间");
const basedir = dirname(dirname(await realpath(executable)));
const parent = await realpath(tmpdir());
const root = await mkdtemp(join(parent, "agenda-cutover-"));
const database = "agenda_rehearsal_" + randomBytes(8).toString("hex");
const password = randomBytes(24).toString("hex");
const args = [
  "--no-defaults",
  "--console",
  "--basedir=" + basedir,
  "--skip-log-bin",
  "--mysqlx=OFF",
  "--local-infile=OFF",
  "--secure-file-priv=NULL",
];
const options = { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] };

async function temporaryServer(folder, action, initialize = false) {
  const datadir = "--datadir=" + join(root, folder);
  if (initialize) {
    const child = spawn(executable, [...args, datadir, "--initialize-insecure"], options);
    let error = "";
    child.stderr.on("data", (d) => {
      error = (error + d).slice(-900);
    });
    const [status] = await once(child, "exit");
    if (status !== 0) throw new Error("初始化临时库失败 " + error);
  }
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  server.close();
  await once(server, "close");
  const init = [];
  if (initialize) {
    const initFile = join(root, "create-local-user.sql");
    await writeFile(
      initFile,
      "ALTER USER 'root'@'localhost' IDENTIFIED BY '" +
        password +
        "';\nCREATE DATABASE " +
        database +
        " CHARACTER SET utf8mb4;\n",
      { flag: "wx", mode: 0o600 },
    );
    init.push("--init-file=" + initFile);
  }
  const mysqlProcess = spawn(
    executable,
    [...args, datadir, "--port=" + port, "--bind-address=127.0.0.1", ...init],
    options,
  );
  let log = "";
  mysqlProcess.stderr.on("data", (d) => {
    log = (log + d).slice(-4000);
  });
  const done = once(mysqlProcess, "exit");
  let ready = false;
  const pool = mysql.createPool({
    host: "127.0.0.1",
    port,
    user: "root",
    database,
    password,
    namedPlaceholders: true,
    connectionLimit: 6,
    connectTimeout: 2500,
  });
  try {
    for (let n = 0; n < 300 && mysqlProcess.exitCode === null && !log.includes("ready for connections"); n++)
      await sleep(100);
    if (!log.includes("ready for connections")) throw new Error("临时服务器未能启动 " + log.slice(-1000));
    await pool.query("SELECT 1");
    ready = true;
    return await action(pool);
  } finally {
    let clean = false;
    try {
      if (ready) {
        await pool.query("SHUTDOWN");
        clean = true;
      }
    } finally {
      await pool.end();
      if (!clean && mysqlProcess.exitCode === null) mysqlProcess.kill();
      const [status] = await done;
      if (ready && status !== 0) throw new Error("临时服务器未正常关闭，不能继续备份");
    }
  }
}
const copyTimes = {};
async function coldCopy(from, to) {
  const start = performance.now();
  await cp(join(root, from), join(root, to), { recursive: true, errorOnExist: true, force: false });
  copyTimes[to + "Ms"] = Math.round(performance.now() - start);
}
try {
  const baseline = await temporaryServer("old", (pool) => seedCutover(pool, extra), true);
  await coldCopy("old", "backup");
  await coldCopy("backup", "restored");
  const trial = await temporaryServer("restored", (pool) => rehearseCutover(pool, baseline));
  await coldCopy("restored", "afterBackup");
  await coldCopy("afterBackup", "afterRestore");
  const recovery = await temporaryServer("afterRestore", (pool) => verifyRecoveredCutover(pool, trial));
  console.log(JSON.stringify({ ...trial.summary, ...recovery, copyTimes }));
} catch (error) {
  console.error(String(error.stack).replaceAll(password, "[redacted]").slice(0, 1800));
  process.exitCode = 1;
} finally {
  const resolved = await realpath(root);
  if (
    resolved !== root ||
    dirname(resolved) !== parent ||
    !/^agenda-cutover-[a-zA-Z0-9_-]+$/.test(basename(resolved))
  )
    throw new Error("临时路径不匹配");
  await rm(resolved, { recursive: true, maxRetries: 4, retryDelay: 250 });
}
