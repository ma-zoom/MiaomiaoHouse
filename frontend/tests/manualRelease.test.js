import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { publish } from "../scripts/release.mjs";

const tool = fileURLToPath(new URL("../scripts/release.mjs", import.meta.url));
const read = file => readFileSync(file, "utf8");

function site(root, version) {
  mkdirSync(join(root, "assets"), { recursive: true });
  writeFileSync(join(root, "assets", version + ".js"), version);
  writeFileSync(join(root, "assets", "base.css"), "shared");
  writeFileSync(join(root, "sw.js"), version);
  writeFileSync(join(root, "manifest.webmanifest"), "{}");
  writeFileSync(join(root, "index.html"), '<link href="/assets/base.css"><div id="app"></div><script src="/assets/' + version + '.js"></script>');
}

function setup(t) {
  const root = mkdtempSync(join(tmpdir(), "ma-release-test-"));
  t.after(() => {
    if (dirname(root) === tmpdir() && root.startsWith(join(tmpdir(), "ma-release-test-"))) {
      rmSync(root, { recursive: true, force: true });
    }
  });
  const live = join(root, "live"), dist = join(root, "dist");
  site(live, "v1");
  site(dist, "v2");
  for (const name of ["scripts", "deploy", "public"]) mkdirSync(join(root, name));
  copyFileSync(tool, join(root, "scripts/release.mjs"));
  writeFileSync(join(root, "deploy/nginx-frontend.conf"), "");
  writeFileSync(join(root, "public/sw.js"), "v2");
  writeFileSync(join(dist, ".env"), "never publish");
  execFileSync(process.execPath, [join(root, "scripts/release.mjs"), "pack"]);
  const bundle = join(root, "dist-packages", readdirSync(join(root, "dist-packages"))[0]);
  return { root, live, source: join(bundle, "dist"), cli: join(bundle, "release.mjs") };
}

test("uploaded bundle can publish and roll back without removing either generation", t => {
  const { live, source, cli } = setup(t);
  assert.equal(existsSync(join(source, ".env")), false);
  const run = (...args) => execFileSync(process.execPath, [cli, ...args, "--live", live], { encoding: "utf8" });
  const backup = run("publish").match(/\d{17}-\w+/)[0];
  assert.equal(read(join(live, "sw.js")), "v2");
  assert.match(read(join(live, "index.html")), /v2\.js/);
  assert.equal(read(join(live, "assets/v1.js")), "v1");
  assert.equal(existsSync(join(live, "release-files.json")), false);
  assert.equal(publish(source, live), null);
  run("rollback", backup);
  assert.equal(read(join(live, "sw.js")), "v1");
  assert.match(read(join(live, "index.html")), /v1\.js/);
  assert.equal(read(join(live, "assets/v2.js")), "v2");
});

test("partial or corrupted uploads fail before switching the entry", t => {
  const { live, source } = setup(t);
  const entry = read(join(live, "index.html"));
  writeFileSync(join(source, "sw.js"), "truncated");
  assert.throws(() => publish(source, live), /校验失败/);
  assert.equal(read(join(live, "index.html")), entry);
  assert.equal(read(join(live, "sw.js")), "v1");
  assert.equal(existsSync(join(live, "assets/v2.js")), false);
});

test("same-name asset conflict and overlapping publishes preserve the old version", t => {
  const { live, source } = setup(t);
  writeFileSync(join(live, "assets/base.css"), "other");
  assert.throws(() => publish(source, live), /同名/);
  assert.equal(read(join(live, "assets/base.css")), "other");
  mkdirSync(join(live + "-releases", ".publishing"));
  assert.throws(() => publish(source, live), { code: "EEXIST" });
  assert.equal(read(join(live, "sw.js")), "v1");
});

test("refuse to publish a bundle inside the live site or an unrelated directory", t => {
  const { root, source } = setup(t);
  assert.throws(() => publish(source, source), /相互独立/);
  assert.throws(() => publish(source, join(root, "scripts")), /缺少入口/);
});
