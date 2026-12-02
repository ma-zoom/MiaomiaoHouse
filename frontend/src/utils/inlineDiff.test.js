import test from "node:test";
import assert from "node:assert/strict";
import { compareText } from "./textDiff.js";
import { compareJson } from "./jsonDiff.js";
import { createInlineDocument, inlineChangeColumn, inlineChangeLine } from "./inlineDiff.js";

test("raw code highlights retain tabs, source lines and trailing empty line", () => {
  const a = 'class Order {\r\n\tString status = "Pending";\r\n}\r\n';
  const b = 'class Order {\n\tString status = "pending";\n}\n';
  const result = compareText(a, b), document = createInlineDocument(a, result, "a");
  assert.equal(document.rows.length, 4);
  assert.equal(document.rows[1].text, '\tString status = "Pending";');
  assert.equal(document.rows[1].segments.map(segment => segment.text).join(""), document.rows[1].text);
  assert.equal(document.rows[1].segments.find(segment => segment.changed).text, "P");
  assert.deepEqual(document.rows[1].changeIds, [0]);
  assert.equal(document.counterpartLines.get(3), 3);
  assert.equal(document.rows[3].text, "");
});

test("JSON inline ranges mark the original CRLF text without sorting or formatting", () => {
  const a = '{\r\n "z":2,\r\n "a":{"v":1,"s":"保留中文"}\r\n}';
  const b = '{"a":{"v":3,"s":"保留中文"},"z":2}';
  const result = compareJson(a, b), document = createInlineDocument(a, result, "a");
  assert.deepEqual(document.rows.map(row => row.text), a.split("\r\n"));
  assert.equal(document.rows[2].segments.filter(segment => segment.changed).map(segment => segment.text).join(""), "1");
  assert.equal(document.rows[1].type, "equal");
  assert.equal(result.changes[0].path, "$.a.v");
  assert.equal(inlineChangeLine(result, "a", 0, 4), 3);
});

test("multiline JSON type changes and multiple values on one line keep all source ranges", () => {
  const a = '{"list":[\n  1,\n  2\n],"x":1,"y":2}';
  const b = '{"list":true,"x":3,"y":4}';
  const result = compareJson(a, b), document = createInlineDocument(a, result, "a");
  assert.equal(result.changes.length, 3);
  assert.ok(document.rows.every(row => row.type === "modify"));
  assert.deepEqual(document.rows[3].changeIds, [0, 1, 2]);
  assert.equal(document.rows[3].segments.map(segment => segment.text).join(""), '],"x":1,"y":2}');
  assert.equal(document.rows[3].segments.filter(segment => segment.changed).map(segment => segment.text).join(""), "]12");
});

test("an insertion locates its boundary on the empty side without adding fake source lines", () => {
  const result = compareText("same\nend", "same\nadded\nend"), document = createInlineDocument("same\nend", result, "a");
  assert.equal(document.rows.length, 2);
  assert.equal(inlineChangeLine(result, "a", 0, 2), 2);
  assert.equal(inlineChangeLine(result, "b", 0, 3), 2);
  assert.equal(document.rows[1].type, "equal");
  const json = compareJson('{"x":1}', '{"x":1,"new":2}');
  assert.equal(inlineChangeLine(json, "a", 0, 1), null);
});

test("code character navigation keeps the exact column after tabs and Unicode", () => {
  const prefix = '\t\tString 中文 = "' + 'same '.repeat(200);
  const a = prefix + 'OLD";', b = prefix + 'NEW";', result = compareText(a, b);
  assert.equal(inlineChangeColumn(result, "a", 0, createInlineDocument(a, result, "a")), prefix.length);
  assert.equal(inlineChangeColumn(result, "b", 0, createInlineDocument(b, result, "b")), prefix.length);
});

test("JSON navigation columns use raw offsets for compact and CRLF source", () => {
  const a = '{\r\n "padding":"' + '填充'.repeat(100) + '","value":1\r\n}', b = '{"value":2,"padding":"' + '填充'.repeat(100) + '"}';
  const result = compareJson(a, b), document = createInlineDocument(a, result, "a");
  assert.equal(inlineChangeColumn(result, "a", 0, document), document.rows[1].text.indexOf(':1') + 1);
  assert.equal(inlineChangeColumn(result, "b", 0, createInlineDocument(b, result, "b")), b.indexOf(':2') + 1);
});

test("added content locates its first nonblank character and missing sides use the boundary", () => {
  const a = "same\n", b = "same\n\t\tadded\n", result = compareText(a, b);
  assert.equal(inlineChangeColumn(result, "a", 0, createInlineDocument(a, result, "a")), 0);
  assert.equal(inlineChangeColumn(result, "b", 0, createInlineDocument(b, result, "b")), 2);
});
