import { isSpreadsheet, normalizeSpreadsheet, spreadsheetPlainText } from "../../shared/noteSpreadsheet.mjs";

export const NOTES_MENU_KEY = "notes";
export const emptyNoteContent = () => ({ type: "doc", content: [{ type: "paragraph" }] });

export function noteError(message, status = 400, code = "invalid_note") {
  return Object.assign(new Error(message), { status, code });
}

export function noteId(value) {
  if (typeof value !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value)) {
    throw noteError("笔记编号不正确。");
  }
  return value.toLowerCase();
}

export function noteRevision(value) {
  if (!Number.isSafeInteger(value) || value < 1) throw noteError("笔记版本不正确。");
  return value;
}

// Rebuild an allowlisted document; never persist client HTML or arbitrary attributes.
export function normalizeNoteContent(value) {
  if (isSpreadsheet(value)) {
    try {
      const content = normalizeSpreadsheet(value);
      return { content, plainText: spreadsheetPlainText(content) };
    } catch (error) { throw noteError(error.message); }
  }
  let nodes = 0;
  let chars = 0;
  const inlineTypes = new Set(["text", "hardBreak"]);
  const blockTypes = new Set(["paragraph", "heading", "bulletList", "orderedList", "blockquote", "horizontalRule"]);
  function visit(node, parent, depth) {
    if (!node || typeof node !== "object" || Array.isArray(node) || ++nodes > 20000 || depth > 20) throw noteError("笔记内容结构不正确或过于复杂。");
    const type = node.type;
    const allowed = parent === null ? type === "doc"
      : ["paragraph", "heading"].includes(parent) ? inlineTypes.has(type)
      : ["bulletList", "orderedList"].includes(parent) ? type === "listItem"
      : blockTypes.has(type);
    if (!allowed) throw noteError("笔记包含不支持的格式。");
    const out = { type };
    if (inlineTypes.has(type)) {
      if (type === "text") {
        if (typeof node.text !== "string" || !node.text.length || (chars += node.text.length) > 100000) throw noteError("正文最多 10 万字符，且文字节点不能为空。");
        out.text = node.text;
      }
      if (node.marks !== undefined) {
        if (!Array.isArray(node.marks) || node.marks.length > 8) throw noteError("文字格式不正确。");
        out.marks = node.marks.map(mark => {
          if (["bold", "italic", "strike", "underline"].includes(mark?.type)) return { type: mark.type };
          if (mark?.type === "textStyle") {
            const color = mark.attrs?.color;
            if (color == null) return { type: "textStyle" };
            if (typeof color !== "string" || !/^(#[\da-f]{6}|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\))$/i.test(color)) throw noteError("文字颜色不正确。");
            return { type: "textStyle", attrs: { color } };
          }
          throw noteError("文字包含不支持的格式。");
        });
      }
      return out;
    }
    if (type === "heading") {
      if (![1, 2, 3].includes(node.attrs?.level)) throw noteError("仅支持一级、二级、三级标题。");
      out.attrs = { level: node.attrs.level };
    }
    if (type === "orderedList") {
      const start = node.attrs?.start ?? 1;
      if (!Number.isSafeInteger(start) || start < 1 || start > 1000000) throw noteError("列表编号不正确。");
      out.attrs = { start };
    }
    if (["hardBreak", "horizontalRule"].includes(type)) return out;
    if (node.content !== undefined && !Array.isArray(node.content)) throw noteError("笔记内容结构不正确。");
    const children = node.content || [];
    if (["doc", "blockquote", "bulletList", "orderedList", "listItem"].includes(type) && !children.length) throw noteError("笔记段落结构不完整。");
    if (type === "listItem" && children[0]?.type !== "paragraph") throw noteError("列表项必须以正文段落开始。");
    if (children.length) out.content = children.map(child => visit(child, type, depth + 1));
    return out;
  }
  const content = visit(value, null, 0);
  if (Buffer.byteLength(JSON.stringify(content), "utf8") > 800000) throw noteError("笔记格式数据过大，请拆分为多篇笔记。", 413);
  function plain(node) {
    if (node.type === "text") return node.text;
    if (node.type === "hardBreak") return "\n";
    const text = (node.content || []).map(plain).join("");
    return ["paragraph", "heading"].includes(node.type) ? `${text}\n` : text;
  }
  return { content, plainText: plain(content).trimEnd() };
}

function fields(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw noteError("笔记数据不正确。");
  if (typeof input.title !== "string" || input.title.length > 120) throw noteError("标题最多 120 字符。");
  if (typeof input.isPinned !== "boolean") throw noteError("置顶状态不正确。");
  return { title: input.title.trim(), isPinned: input.isPinned, ...normalizeNoteContent(input.content) };
}

export function normalizeNoteQuery(query = {}) {
  const page = Number(query.page ?? 1);
  const pageSize = Number(query.pageSize ?? 30);
  const search = query.search ?? "";
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100) throw noteError("分页参数不正确。");
  if (typeof search !== "string" || search.length > 100) throw noteError("搜索词最多 100 字符。");
  if (query.trash !== undefined && !["true", "false"].includes(query.trash)) throw noteError("回收站参数不正确。");
  return { page, pageSize, search: search.trim(), trash: query.trash === "true" };
}

export function createNoteService(store) {
  return {
    list: (uid, query) => store.list(uid, normalizeNoteQuery(query)),
    async get(uid, id) {
      const item = await store.get(uid, noteId(id));
      if (!item) throw noteError("笔记不存在或已永久删除。", 404, "note_not_found");
      return item;
    },
    create: (uid, input) => store.create(uid, noteId(input?.id), fields(input)),
    update: (uid, id, input) => store.update(uid, noteId(id), noteRevision(input?.revision), fields(input)),
    change: (uid, id, revision, action) => store.change(uid, noteId(id), noteRevision(revision), action)
  };
}
