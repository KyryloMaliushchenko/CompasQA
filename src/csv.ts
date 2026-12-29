/**
 * CSV as test management tools and spreadsheets export it: RFC 4180, plus what Excel does around it
 * — a `;` or a tab between values where the locale uses a decimal comma, a `sep=` line naming the
 * separator, a byte order mark, UTF-16 from "Unicode text". Pure, and kept apart from what the
 * values mean (testManagement/csvImport.ts), so every rule here is tested on invented text.
 *
 * Nothing in a value is ever evaluated: a cell that starts with `=` is text like any other.
 */

/** A bigger export than this is refused rather than read: it would sit in memory whole. */
export const MAX_CSV_BYTES = 50 * 1024 * 1024;

export type CsvDelimiter = "," | ";" | "\t";

export interface ParsedCsv {
  /** The first row, each name trimmed. */
  header: string[];
  /** Every other row that has a value, as written (a short row is not padded). */
  rows: string[][];
  delimiter: CsvDelimiter;
}

/**
 * The text of an export file. UTF-8 (with or without a byte order mark) and UTF-16 with its mark are
 * read; anything else — the ANSI code page an old Excel saves "CSV" in — is refused by name, because
 * read as UTF-8 it would turn every accented letter into a replacement character without a word.
 */
export function decodeCsvBytes(bytes: Uint8Array, name: string): string {
  if (bytes.length > MAX_CSV_BYTES) {
    throw new Error(`${name} is ${Math.ceil(bytes.length / 1024 / 1024)} MB; QA Compass reads exports of up to ${MAX_CSV_BYTES / 1024 / 1024} MB.`);
  }
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  try {
    // ignoreBOM keeps the mark in the text, where parseCsv removes it, so both paths agree.
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new Error(`${name} is not UTF-8 text. Export it again as UTF-8, or in Excel save it as "CSV UTF-8 (Comma delimited)".`);
  }
}

/** The separator the header row uses most, outside quotes; a comma when it uses none. */
function detectDelimiter(text: string): CsvDelimiter {
  const counts: Record<CsvDelimiter, number> = { ",": 0, ";": 0, "\t": 0 };
  let quoted = false;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && (char === "\n" || char === "\r")) break;
    else if (!quoted && char in counts) counts[char as CsvDelimiter] += 1;
  }
  const best = (Object.keys(counts) as CsvDelimiter[]).reduce((a, b) => (counts[b] > counts[a] ? b : a), ",");
  return best;
}

/**
 * Rows of values. A value in quotes may hold the separator, a line break and `""` for a quote. A
 * quote inside an unquoted value is kept as a character, as spreadsheets read it. A quote that is
 * opened and never closed is refused with its line: read on, it would swallow the rest of the file
 * into one value, and the rows after it would silently be missing.
 */
export function parseCsv(input: string, name: string): ParsedCsv {
  let text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;

  let delimiter: CsvDelimiter | null = null;
  const hint = /^sep=(.)\r?\n/i.exec(text);
  if (hint && (hint[1] === "," || hint[1] === ";" || hint[1] === "\t")) {
    delimiter = hint[1];
    text = text.slice(hint[0].length);
  }
  delimiter ??= detectDelimiter(text);

  const records: string[][] = [];
  let record: string[] = [];
  let value = "";
  let quoted = false;
  let atStart = true;
  let line = 1;
  let quoteLine = 0;

  const endValue = () => {
    record.push(value);
    value = "";
    atStart = true;
  };
  const endRecord = () => {
    endValue();
    if (record.some((cell) => cell.trim() !== "")) records.push(record);
    record = [];
  };

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          value += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        if (char === "\n" || (char === "\r" && text[index + 1] !== "\n")) line += 1;
        value += char;
      }
      continue;
    }
    if (char === '"' && atStart) {
      quoted = true;
      atStart = false;
      quoteLine = line;
    } else if (char === delimiter) {
      endValue();
    } else if (char === "\r" || char === "\n") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      endRecord();
      line += 1;
    } else {
      value += char;
      atStart = false;
    }
  }
  if (quoted) throw new Error(`${name}: a quoted value that starts on line ${quoteLine} never closes.`);
  if (value !== "" || record.length) endRecord();

  const [header, ...rows] = records;
  if (!header) throw new Error(`${name} is empty: it has no header row.`);
  return { header: header.map((cell) => cell.trim()), rows, delimiter };
}
