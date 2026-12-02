import test from "node:test";
import assert from "node:assert/strict";
import { compareText } from "./textDiff.js";
import { compareJson, canonicalNumber } from "./jsonDiff.js";
import { visibleDiffRows, unifiedDiffRows } from "./diffModel.js";
import { MAX_DIFF_BYTES, readTextFile, validateTextInput } from "./readTextFile.js";

test("empty and identical input have no navigable changes", () => {
  assert.equal(compareText("", "").changes.length, 0);
  assert.equal(compareText("a\nb\n", "a\nb\n").changes.length, 0);
  assert.equal(compareText("", "a\nb").changes[0].aSourceLine, null);
  assert.equal(compareText("a", "").changes[0].type, "remove");
});

test("inserted lines do not shift the following unchanged lines", () => {
  const result = compareText("a\nb\nc\n", "a\nnew\nb\nc\n");
  assert.equal(result.changes.length, 1);
  assert.equal(result.stats.added, 1);
  assert.deepEqual(result.rows.map(row => [row.a?.line, row.b?.line, row.type]), [[1, 1, "equal"], [undefined, 2, "add"], [2, 3, "equal"], [3, 4, "equal"]]);
});

test("separated changes, EOF newline and Unicode highlights", () => {
  const result = compareText("你好🐱\nsame\nold\n", "你好🐶\nsame\nnew\n");
  assert.equal(result.changes.length, 2);
  assert.equal(result.rows[0].a.segments.map(x => x.text).join(""), "你好🐱");
  assert.equal(result.rows[0].b.segments.map(x => x.text).join(""), "你好🐶");
  assert.equal(compareText("a\n", "a").changes.length, 1);
  assert.equal(compareText("a\r\nb\r\n", "a\nb\n").changes.length, 0);
  assert.equal(compareText("x  \n", "x\n", { ignoreTrailingWhitespace: true }).changes.length, 0);
  assert.equal(compareText("x  \n", "x\n").changes.length, 1);
});

test("folded and unified results retain change IDs and all navigation targets", () => {
  const a = Array.from({ length: 100 }, (_, i) => `line ${i}`);
  const b = [...a]; b[20] = "change A"; b[80] = "change B";
  const result = compareText(a.join("\n"), b.join("\n"));
  const folded = visibleDiffRows(result, true);
  assert.ok(folded.some(item => item.gap));
  for (const change of result.changes) assert.ok(folded.some(item => item.index === change.firstRow));
  assert.equal(unifiedDiffRows(result, true).filter(item => item.index === result.changes[0].firstRow).length, 2);
});

test("JSON ignores key order, formatting and equivalent decimal notation", () => {
  const result = compareJson('{"a":1,"b":{"c":"中文"}}', '{\n"b":{"c":"中文"}, "a":1.00e0\n}');
  assert.equal(result.changes.length, 0);
  assert.equal(canonicalNumber("-0.0e50"), canonicalNumber("0"));
  assert.equal(canonicalNumber("12300"), canonicalNumber("1.23e4"));
});

test("JSON preserves large integers, types, missing values and unsafe property names", () => {
  assert.equal(compareJson('{"id":9007199254740992}', '{"id":9007199254740993}').changes.length, 1);
  const result = compareJson('{"v":null,"t":1,"__proto__":2}', '{"t":"1","__proto__":3}');
  assert.equal(result.changes.length, 3);
  assert.ok(result.changes.some(item => item.path === "$.t" && item.type === "type"));
  assert.ok(result.changes.some(item => item.path === "$.v" && item.type === "remove"));
});

test("JSON sequence alignment identifies array insertion without cascading changes", () => {
  const result = compareJson('[{"v":1},{"v":2}]', '[{"v":0},{"v":1},{"v":2}]');
  assert.equal(result.changes.length, 1);
  assert.equal(result.changes[0].type, "add");
  assert.equal(result.changes[0].path, "$[0]");
  assert.ok(compareJson('[1,2]', '[2,1]').changes.length > 0);
});

test("JSON source ranges map to the original compact or multiline document", () => {
  const a = '{\n  "z":2,\n  "a": {"v":1}\n}';
  const b = '{"a":{"v":3},"z":2}';
  const change = compareJson(a, b).changes[0];
  assert.equal(change.path, "$.a.v");
  assert.equal(change.aSourceLine, 3);
  assert.equal(change.bSourceLine, 1);
  assert.equal(a.slice(change.aOffset, change.aOffset + change.aLength), "1");
  assert.equal(b.slice(change.bOffset, change.bOffset + change.bLength), "3");
});

test("invalid JSON, duplicate keys, comments, trailing commas and deep nesting fail explicitly", () => {
  for (const source of ["", '{"a":1,}', '{"a":1,"a":2}', '{/*x*/"a":1}', "[1"]) {
    assert.throws(() => compareJson(source, "{}"), /原内容 A/);
  }
  assert.throws(() => compareJson("[".repeat(65) + "0" + "]".repeat(65), "0"), /64 层/);
});

test("size and computation limits fail rather than report equality", () => {
  assert.throws(() => validateTextInput("x".repeat(MAX_DIFF_BYTES + 1)), /1 MB/);
  assert.throws(() => compareText("x", "y", { timeoutMs: -1 }), /预算/);
  const result = compareText("a".repeat(10000), "b".repeat(10000));
  assert.equal(result.changes.length, 1);
  assert.equal(result.stats.charFallback, 1);
});

function fileOf(bytes, name = "test.txt") {
  return { name, size: bytes.byteLength, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
}

test("file reader handles UTF-8 BOM, UTF-16 BOM, GBK and empty input", async () => {
  assert.equal((await readTextFile(fileOf(new TextEncoder().encode("\ufeff中文")))).text, "中文");
  assert.equal((await readTextFile(fileOf(Uint8Array.from([255, 254, 45, 78, 135, 101])))).text, "中文");
  assert.equal((await readTextFile(fileOf(Uint8Array.from([254, 255, 78, 45, 101, 135])))).text, "中文");
  assert.equal((await readTextFile(fileOf(Uint8Array.from([0xd6, 0xd0, 0xce, 0xc4])), "gbk")).text, "中文");
  assert.equal((await readTextFile(fileOf(new Uint8Array()))).text, "");
});

test("binary, unsupported files and failed decoding are rejected", async () => {
  await assert.rejects(readTextFile(fileOf(Uint8Array.from([0, 1, 2]))), /二进制/);
  await assert.rejects(readTextFile(fileOf(new Uint8Array(), "report.pdf")), /文本文件/);
  await assert.rejects(readTextFile(fileOf(Uint8Array.from([0xff, 0x80]))), /解码失败/);
  await assert.rejects(readTextFile({ size: MAX_DIFF_BYTES + 1, arrayBuffer: async () => new ArrayBuffer(0) }), /1 MB/);
});

test("Java and LotusScript source files retain their exact code on upload", async () => {
  const source = "Sub Initialize\n\tPrint \"中文\"\nEnd Sub\n";
  const fixtures = [["RetryPolicy.java", 'public class RetryPolicy {\n\tString status = "中文";\n}\n'], ["Agent.lss", source], ["Library.ls", source]];
  for (const [name, code] of fixtures) {
    const loaded = await readTextFile(fileOf(new TextEncoder().encode(code), name));
    assert.equal(loaded.name, name);
    assert.equal(loaded.text, code);
  }
  const gbk = await readTextFile(fileOf(Uint8Array.from([0xd6, 0xd0, 0xce, 0xc4]), "Agent.lss"), "gbk");
  assert.equal(gbk.text, "中文");
});

test("Java comparison keeps string case, changed return values and source line navigation", () => {
  const a = ["public class RetryPolicy {", '\tString status = "Pending";', "\tint limit() {", "\t\treturn 1;", "\t}", "}"].join("\n");
  const b = ["public class RetryPolicy {", '\tString status = "pending";', "\tint limit() {", "\t\treturn 3;", "\t}", "}"].join("\n");
  const result = compareText(a, b);
  assert.equal(result.changes.length, 2);
  assert.deepEqual(result.changes.map(change => [change.aSourceLine, change.bSourceLine]), [[2, 2], [4, 4]]);
  assert.equal(result.rows[1].a.text, '\tString status = "Pending";');
  assert.equal(result.rows[1].b.text, '\tString status = "pending";');
  assert.equal(result.rows[3].b.segments.map(segment => segment.text).join(""), "\t\treturn 3;");
});

test("LotusScript comparison preserves comments, tabs, string case and inserted lines", () => {
  const a = ["Option Public", "Sub Initialize", "\tDim doc As NotesDocument", '\tPrint "Pending"', "\tCall doc.Save(True, False)", "End Sub"].join("\n");
  const b = ["Option Public", "Sub Initialize", "\tDim doc As NotesDocument", '\tPrint "pending"', "\tCall doc.Save(True, False)", "\t' 已完成审批", "End Sub"].join("\n");
  const result = compareText(a, b);
  assert.equal(result.changes.length, 2);
  assert.equal(result.stats.modified, 1);
  assert.equal(result.stats.added, 1);
  assert.equal(result.changes[0].aSourceLine, 4);
  assert.equal(result.changes[1].bSourceLine, 6);
  assert.equal(result.rows[3].a.text, '\tPrint "Pending"');
  assert.equal(result.rows[5].b.text, "\t' 已完成审批");
  assert.ok(compareText("\tCall RunTask\n", "    Call RunTask\n", { ignoreTrailingWhitespace: true }).changes.length > 0);
});
