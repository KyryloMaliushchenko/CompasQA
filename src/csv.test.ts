import test from "node:test";
import assert from "node:assert/strict";
import { decodeCsvBytes, MAX_CSV_BYTES, parseCsv } from "./csv.js";

test("a value in quotes keeps its separators, line breaks and doubled quotes", () => {
  const text = 'ID,Title,Steps\r\nC1,"Pay, then save the card","1. Open the cart\r\n2. Pay"\r\nC2,"Say ""hello""",\r\n';
  const parsed = parseCsv(text, "cases.csv");
  assert.deepEqual(parsed.header, ["ID", "Title", "Steps"]);
  assert.deepEqual(parsed.rows, [
    ["C1", "Pay, then save the card", "1. Open the cart\r\n2. Pay"],
    ["C2", 'Say "hello"', ""],
  ]);
  assert.equal(parsed.delimiter, ",");
});

test("the separator is the one the header uses: a semicolon or a tab where Excel writes them", () => {
  assert.equal(parseCsv("Case ID;Status;Run\nC1;Passed;Sprint 1\n", "r.csv").delimiter, ";");
  assert.deepEqual(parseCsv("Case ID;Status;Run\nC1;Passed;Sprint 1, part 2\n", "r.csv").rows, [["C1", "Passed", "Sprint 1, part 2"]]);
  assert.equal(parseCsv("ID\tTitle\nC1\tPay\n", "t.csv").delimiter, "\t");
  // A comma inside a quoted header does not count as the separator.
  assert.equal(parseCsv('"Title, short";Status\nPay;Passed\n', "r.csv").delimiter, ";");
});

test("Excel's sep= line names the separator and is not a row", () => {
  const parsed = parseCsv("sep=;\r\nID;Title\r\nC1;Pay, then save\r\n", "cases.csv");
  assert.deepEqual(parsed.header, ["ID", "Title"]);
  assert.deepEqual(parsed.rows, [["C1", "Pay, then save"]]);
});

test("a byte order mark, blank lines and spaces around header names are dropped", () => {
  const parsed = parseCsv("﻿ ID , Title\n\nC1,Pay\n,\n\nC2,Refund", "cases.csv");
  assert.deepEqual(parsed.header, ["ID", "Title"]);
  assert.deepEqual(parsed.rows, [
    ["C1", "Pay"],
    ["C2", "Refund"],
  ]);
});

test("a quote inside an unquoted value is a character, as spreadsheets read it", () => {
  assert.deepEqual(parseCsv('ID,Title\nC1,The 15" screen\n', "c.csv").rows, [["C1", 'The 15" screen']]);
});

test("a quote that never closes is refused with its line, not read as the rest of the file", () => {
  assert.throws(() => parseCsv('ID,Title\nC1,Pay\nC2,"Refund\nC3,Cancel\n', "cases.csv"), /cases\.csv: a quoted value that starts on line 3 never closes/);
});

test("an empty file is refused", () => {
  assert.throws(() => parseCsv("\r\n\r\n", "cases.csv"), /cases\.csv is empty/);
});

test("UTF-8 with or without a mark and UTF-16 with one are read; other encodings are refused by name", () => {
  const utf8 = new TextEncoder().encode("ID,Title\nC1,Café\n");
  assert.equal(parseCsv(decodeCsvBytes(utf8, "a.csv"), "a.csv").rows[0]![1], "Café");
  const marked = new Uint8Array([0xef, 0xbb, 0xbf, ...utf8]);
  assert.deepEqual(parseCsv(decodeCsvBytes(marked, "a.csv"), "a.csv").header, ["ID", "Title"]);

  const text = "ID\tTitle\nC1\tCafé\n";
  const utf16 = new Uint8Array(2 + text.length * 2);
  utf16.set([0xff, 0xfe]);
  for (let index = 0; index < text.length; index += 1) utf16[2 + index * 2] = text.charCodeAt(index);
  assert.equal(parseCsv(decodeCsvBytes(utf16, "u.csv"), "u.csv").rows[0]![1], "Café");

  // "Café" as Windows-1252 writes it: é is the single byte 0xE9, which is not UTF-8.
  const ansi = new Uint8Array([...new TextEncoder().encode("ID,Title\nC1,Caf"), 0xe9, 0x0a]);
  assert.throws(() => decodeCsvBytes(ansi, "old.csv"), /old\.csv is not UTF-8 text/);
});

test("an export over the size limit is refused before it is read", () => {
  assert.throws(() => decodeCsvBytes(new Uint8Array(MAX_CSV_BYTES + 1), "huge.csv"), /huge\.csv is 51 MB/);
});
