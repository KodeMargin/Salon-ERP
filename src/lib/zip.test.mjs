import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { zip } from "./zip.ts";

test("zip() writes an archive unzip reads back", () => {
  const dir = mkdtempSync(join(tmpdir(), "zip-")), file = join(dir, "t.zip");
  const files = { "customers.csv": "name\r\n\"Zoë\"\r\n", "empty.csv": "", "services.csv": "x,".repeat(5000) };
  writeFileSync(file, zip(files));
  execFileSync("unzip", ["-tq", file]); // throws on a bad CRC or header
  for (const [name, content] of Object.entries(files)) assert.equal(execFileSync("unzip", ["-p", file, name]).toString(), content);
});
