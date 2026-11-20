import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig, parseOwnerSetting, readOwnerSettings, writeOwnerSetting } from "../src/config";

const dir = () => mkdtempSync(join(tmpdir(), "settings-test-"));

describe("owner settings", () => {
  test("validate whole numbers in range", () => {
    expect(parseOwnerSetting("maxPlansPerDay", "6")).toBe(6);
    expect(parseOwnerSetting("maxPlansPerDay", 0)).toBe(0);
    expect(parseOwnerSetting("maxPlansPerDay", 100)).toBe(100);
    for (const bad of [-1, 101, 2.5, "", "6x", "1e1", null, undefined]) expect(typeof parseOwnerSetting("maxPlansPerDay", bad)).toBe("string");
  });

  test("override config.json; bad files and entries are ignored", () => {
    const d = dir();
    const file = join(d, "settings.json");
    expect(loadConfig(undefined, file).maxPlansPerDay).toBe(loadConfig(undefined, null).maxPlansPerDay);
    writeOwnerSetting("maxPlansPerDay", 3, file);
    expect(loadConfig(undefined, file).maxPlansPerDay).toBe(3);
    writeFileSync(file, JSON.stringify({ maxPlansPerDay: 500, maxWorkers: 99 }));
    expect(readOwnerSettings(file)).toEqual({});
    expect(loadConfig(undefined, file).maxWorkers).toBe(loadConfig(undefined, null).maxWorkers);
    writeFileSync(file, "{not json");
    expect(readOwnerSettings(file)).toEqual({});
  });
});
