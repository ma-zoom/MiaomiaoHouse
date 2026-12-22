// 本地构建后打包。服务器只需要 Node.js 内置模块，无需安装项目依赖。
import { createHash, randomUUID } from "node:crypto";
import {
  chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  readdirSync, realpathSync, renameSync, rmdirSync, unlinkSync, writeFileSync
} from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { parseArgs, isDeepStrictEqual } from "node:util";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(import.meta.url);
const here = dirname(script);
const frontend = resolve(here, "..");
const manifest = "release-files.json";
const hash = file => createHash("sha256").update(readFileSync(file)).digest("hex");
const sameTree = (x, y) => x === y || x.startsWith(y + sep) || y.startsWith(x + sep);

function directory(path) {
  if (!lstatSync(path).isDirectory()) throw Error("目录无效或为符号链接 " + path);
  return realpathSync(path);
}

function inventory(root) {
  const files = {};
  function visit(folder, prefix = "") {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const name = prefix + entry.name;
      if (!prefix && name !== "assets" && name !== "icons" && name !== "pets" &&
          !/^(index\.html|sw\.js|favicon\.svg|manifest\.webmanifest|[\w.-]+\.wasm)$/.test(name)) continue;
      if (entry.name.startsWith(".") || entry.name.includes("\\") || entry.name.includes(":")) {
        throw Error("静态目录存在异常文件 " + name);
      }
      const file = join(folder, entry.name);
      if (entry.isDirectory()) visit(file, name + "/");
      else if (entry.isFile()) files[name] = hash(file);
      else throw Error("静态资源不能是符号链接 " + file);
    }
  }
  visit(root);
  for (const name of ["index.html", "sw.js", "manifest.webmanifest"]) {
    if (!files[name]) throw Error("缺少文件 " + name);
  }
  const html = readFileSync(join(root, "index.html"), "utf8");
  const refs = [...html.matchAll(/(?:href|src)=["']\/(assets\/[^"'?#]+)/g)].map(m => m[1]);
  if (!html.includes('id="app"') || !refs.some(n => n.endsWith(".js")) || !refs.some(n => n.endsWith(".css")) ||
      refs.some(n => !files[n])) throw Error("入口引用的脚本或样式不完整");
  return files;
}

function seal(folder) {
  const files = inventory(folder);
  writeFileSync(join(folder, manifest), JSON.stringify(files, null, 2) + "\n", { flag: "wx" });
  return files;
}

function verify(folder) {
  const files = inventory(folder);
  if (!isDeepStrictEqual(files, JSON.parse(readFileSync(join(folder, manifest), "utf8")))) {
    throw Error("文件校验失败，请重新上传完整发布包");
  }
  return files;
}

// 在目标文件旁写入临时文件，校验后同目录改名。入口始终最后切换。
function replaceFile(source, target, expected) {
  mkdirSync(dirname(target), { recursive: true });
  const tmp = join(dirname(target), ".release-" + randomUUID());
  try {
    copyFileSync(source, tmp);
    if (hash(tmp) !== expected) throw Error("复制校验失败 " + target);
    chmodSync(tmp, 0o644);
    renameSync(tmp, target);
  } finally {
    if (existsSync(tmp)) unlinkSync(tmp);
  }
}

function applyFiles(source, live, files, current) {
  const queue = Object.keys(files).filter(name => files[name] !== current[name]);
  const order = n => n === "index.html" ? 3 : n === "sw.js" ? 2 : n.startsWith("assets/") ? 0 : 1;
  for (const name of queue.sort((a, b) => order(a) - order(b))) {
    replaceFile(join(source, name), join(live, name), files[name]);
  }
}

export function publish(sourcePath, livePath) {
  const source = directory(sourcePath);
  const files = verify(source);
  const live = resolve(livePath);
  const history = live + "-releases";
  mkdirSync(dirname(live), { recursive: true });
  if (sameTree(source, join(realpathSync(dirname(live)), basename(live)))) {
    throw Error("发布包与站点目录必须相互独立");
  }
  mkdirSync(history, { recursive: true });
  directory(history);
  const lock = join(history, ".publishing");
  mkdirSync(lock);
  try {
    mkdirSync(live, { recursive: true });
    directory(live);
    const current = existsSync(join(live, "index.html")) ? inventory(live) : {};
    if (!current["index.html"] && readdirSync(live).length) {
      throw Error("非空站点缺少入口，请核对目标路径");
    }
    for (const name of Object.keys(files)) {
      if (name.startsWith("assets/") && current[name] && files[name] !== current[name]) {
        throw Error("同名静态资源的内容不同，已停止 " + name);
      }
    }
    if (Object.keys(files).every(n => files[n] === current[n])) return null;
    let backup;
    if (current["index.html"]) {
      backup = mkdtempSync(join(history, new Date().toISOString().replace(/\D/g, "") + "-"));
      applyFiles(live, backup, current, {});
      if (!isDeepStrictEqual(seal(backup), current)) throw Error("备份校验失败");
      console.log("切换前备份", basename(backup));
    }
    try {
      applyFiles(source, live, files, current);
    } catch (err) {
      // 不删除已写入的带哈希资源。先复原可能已经更新的固定文件。
      if (backup) applyFiles(backup, live, current, {});
      throw err;
    }
    return { backup: backup && basename(backup), entry: files["index.html"] };
  } finally {
    rmdirSync(lock);
  }
}

// 只收集站点静态文件。部署工具、校验清单和备份始终留在站点目录以外。
function pack() {
  const dist = directory(join(frontend, "dist"));
  const files = inventory(dist);
  if (files["sw.js"] !== hash(join(frontend, "public", "sw.js"))) {
    throw Error("构建目录中的 sw.js 已过期，请先重新构建");
  }
  const packages = join(frontend, "dist-packages");
  mkdirSync(packages, { recursive: true });
  const folder = mkdtempSync(join(packages, "release-"));
  const site = join(folder, "dist");
  applyFiles(dist, site, files, {});
  if (!isDeepStrictEqual(seal(site), files)) throw Error("打包校验失败");
  copyFileSync(join(frontend, "deploy", "nginx-frontend.conf"), join(folder, "nginx-frontend.conf"));
  copyFileSync(script, join(folder, "release.mjs"));
  console.log("请上传整个发布包到站点以外的独立目录", folder);
}

function main() {
  const { positionals: [action, arg, ...extra], values } = parseArgs({
    options: { live: { type: "string" } }, allowPositionals: true
  });
  if (extra.length) throw Error("参数过多");
  if (action === "pack" && !arg && !values.live) return pack();
  const site = join(here, "dist");
  if (action === "verify" && !arg) {
    console.log("发布包校验通过", Object.keys(verify(site)).length, "个文件");
    return;
  }
  if (!values.live) throw Error("请用 --live 明确指定线上静态文件目录");
  const live = resolve(values.live);
  let source;
  if (action === "publish" && !arg) source = site;
  else if (action === "rollback" && /^\d{17}-[a-zA-Z0-9]+$/.test(arg)) {
    source = join(live + "-releases", arg);
  } else throw Error("用法：pack | verify | publish --live 站点目录 | rollback 备份编号 --live 站点目录");
  const result = publish(source, live);
  console.log(result ? "切换成功 " + result.entry : "内容一致，无需切换");
}

if (process.argv[1] && realpathSync(process.argv[1]) === script) {
  try { main(); }
  catch (err) { console.error(err.message); process.exitCode = 1; }
}
