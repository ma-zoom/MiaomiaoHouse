import { describe, expect, it } from "vitest";
import { getLaunchArgs } from "../src/desktopAppService.js";

describe("desktop application launch arguments", () => {
  it("opens an Explorer folder argument explicitly instead of falling back to Documents", () => {
    expect(
      getLaunchArgs({
        executable: "C:/Windows/explorer.exe",
        args: ["E:/123MA/myProjectMA"]
      })
    ).toEqual(["/e,E:\\123MA\\myProjectMA"]);
  });

  it("keeps non-Explorer application arguments unchanged", () => {
    expect(
      getLaunchArgs({
        executable: "C:/Windows/System32/notepad.exe",
        args: ["E:/123MA/myProjectMA/readme.txt"]
      })
    ).toEqual(["E:/123MA/myProjectMA/readme.txt"]);
  });
});
