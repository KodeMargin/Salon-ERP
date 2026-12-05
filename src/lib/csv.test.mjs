import assert from "node:assert/strict";
import { test } from "node:test";
import { cell, csvResponse } from "./csv.ts";

test("cells are quoted and formulas defused; E.164 phones stay numbers", () => {
  assert.equal(cell('say "hi"'), '"say ""hi"""');
  assert.equal(cell("=SUM(A1)"), `"'=SUM(A1)"`);
  assert.equal(cell("-5"), `"'-5"`);
  assert.equal(cell("+94771234567"), '"+94771234567"');
  assert.equal(cell(null), '""');
});

test("csvResponse has a BOM and CRLF lines", async () => {
  // Raw bytes: .text() would strip the BOM while decoding.
  const body = Buffer.from(await csvResponse("x.csv", [["a", 1], ["b", 2]]).arrayBuffer()).toString("utf8");
  assert.equal(body, '﻿"a","1"\r\n"b","2"\r\n');
});

test("parseCsv reads quotes, embedded newlines, CRLF, a BOM and ; files", async () => {
  const { parseCsv } = await import("./csv.ts");
  assert.deepEqual(parseCsv('﻿name,notes\r\n"Doe, Jane","said ""hi""\nthen left"\r\n\r\nBob,\n'),
    [["name", "notes"], ["Doe, Jane", 'said "hi"\nthen left'], ["Bob", ""]]);
  assert.deepEqual(parseCsv("name;price\nCut;25,50"), [["name", "price"], ["Cut", "25,50"]]);
  assert.deepEqual(parseCsv("a\tb\n1\t2"), [["a", "b"], ["1", "2"]]);
});
