import { describe, expect, it } from "vitest";
import { MemoryCommandLibraryStore } from "../src/commandLibraryStore.js";

describe("command library store", () => {
  it("manages categories and commands with deterministic ordering", async () => {
    const store = new MemoryCommandLibraryStore();
    const shell = await store.createCategory(1, { name: "Shell", description: "终端命令" });
    const git = await store.createCategory(1, { name: "Git", description: "版本控制" });
    const status = await store.createCommand(1, {
      categoryId: git.id,
      title: "查看状态",
      description: "",
      commandText: "git status"
    });
    const log = await store.createCommand(1, {
      categoryId: git.id,
      title: "查看日志",
      description: "最近提交",
      commandText: "git log --oneline -10"
    });

    await store.reorderCategories(1, [git.id, shell.id]);
    await store.reorderCommands(1, git.id, [log.id, status.id]);

    let categories = await store.list(1);
    expect(categories.map((item) => item.name)).toEqual(["Git", "Shell"]);
    expect(categories[0].commands.map((item) => item.title)).toEqual(["查看日志", "查看状态"]);

    await store.updateCommand(1, status.id, {
      categoryId: shell.id,
      title: "查看目录",
      description: "显示文件",
      commandText: "ls -la"
    });
    categories = await store.list(1);
    expect(categories[0].commands).toHaveLength(1);
    expect(categories[1].commands[0]).toMatchObject({ title: "查看目录", commandText: "ls -la" });

    await store.deleteCategory(1, shell.id);
    expect(await store.getCommand(1, status.id)).toBeNull();
  });

  it("isolates users and rejects invalid ownership or ordering", async () => {
    const store = new MemoryCommandLibraryStore();
    const firstUserCategory = await store.createCategory(1, { name: "常用", description: "" });
    const secondUserCategory = await store.createCategory(2, { name: "常用", description: "" });
    const command = await store.createCommand(1, {
      categoryId: firstUserCategory.id,
      title: "测试",
      description: "",
      commandText: "npm test"
    });

    expect(await store.list(2)).toEqual([expect.objectContaining({ id: secondUserCategory.id, commands: [] })]);
    expect(await store.getCommand(2, command.id)).toBeNull();
    await expect(store.createCommand(2, {
      categoryId: firstUserCategory.id,
      title: "越权命令",
      description: "",
      commandText: "whoami"
    })).rejects.toMatchObject({ status: 404 });
    await expect(store.createCategory(1, { name: "常用", description: "重复" })).rejects.toMatchObject({ status: 409 });
    await expect(store.reorderCategories(1, [])).rejects.toMatchObject({ status: 400 });
    await expect(store.reorderCommands(1, firstUserCategory.id, [command.id, command.id])).rejects.toMatchObject({ status: 400 });
  });

  it("keeps append order stable after deletions and rejects exact duplicate category names", async () => {
    const store = new MemoryCommandLibraryStore();
    const first = await store.createCategory(1, { name: "One", description: "" });
    const second = await store.createCategory(1, { name: "Two", description: "" });
    await store.createCategory(1, { name: "Three", description: "" });
    await store.createCategory(1, { name: "Four", description: "" });

    await store.deleteCategory(1, first.id);
    await store.deleteCategory(1, second.id);
    await store.createCategory(1, { name: "Five", description: "" });

    expect((await store.list(1)).map((item) => item.name)).toEqual(["Three", "Four", "Five"]);
    await expect(store.createCategory(1, { name: "Five", description: "重复" })).rejects.toMatchObject({ status: 409 });
  });
});
