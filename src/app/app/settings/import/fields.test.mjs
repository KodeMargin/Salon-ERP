import assert from "node:assert/strict";
import { test } from "node:test";
import { guessMapping, IMPORT_FIELDS, templateHeader } from "./fields.ts";

test("every template column maps itself, for every kind", () => {
  for (const kind of Object.keys(IMPORT_FIELDS)) {
    const header = templateHeader(kind);
    const map = guessMapping(kind, header);
    for (const [i, h] of header.entries()) assert.ok(Object.values(map).includes(i), `${kind}: "${h}" doesn't map`);
    for (const f of IMPORT_FIELDS[kind].filter((f) => f.required)) assert.ok(map[f.key] >= 0, `${kind}: required ${f.key} missing`);
  }
});
