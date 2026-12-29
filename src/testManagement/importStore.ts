import fs from "node:fs";
import path from "node:path";
import { compassPaths } from "../home.js";
import { parseCsvImport, type CsvImport } from "./csvImport.js";

/** Where a project's last `cases:import` is kept. Its test cases and results, never a credential. */
export function csvImportFile(projectKey: string): string {
  return path.join(compassPaths().imports, `${projectKey.toUpperCase()}.json`);
}

const cache = new Map<string, CsvImport | null>();

/**
 * The project's last import on this computer; null when there is none or the file is not one. Read
 * once per process: describing a project and reading its stories ask for it many times over.
 */
export function readCsvImport(projectKey: string): CsvImport | null {
  const key = projectKey.toUpperCase();
  if (cache.has(key)) return cache.get(key) ?? null;
  let data: CsvImport | null = null;
  try {
    data = parseCsvImport(JSON.parse(fs.readFileSync(csvImportFile(key), "utf8")), key);
  } catch {
    data = null;
  }
  cache.set(key, data);
  return data;
}

export function saveCsvImport(data: CsvImport): string {
  const file = csvImportFile(data.project);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Renamed into place: a reader never sees half a file, and a failed write keeps the last import.
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(data)}\n`, "utf8");
  fs.renameSync(temporary, file);
  cache.set(data.project, data);
  return file;
}
