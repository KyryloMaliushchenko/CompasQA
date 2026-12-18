import fs from "node:fs";
import path from "node:path";

/**
 * Changing values in the user's .env without losing anything else in it: every comment, blank
 * line and variable this does not name stays as it was, a variable already set is changed where
 * it stands, and one that is only there as a commented example (`# FIGMA_API_TOKEN=`) is written
 * just below that example, so the file keeps reading in the order its comments explain.
 *
 * Pure apart from `writeEnvFile`, which is the one place the file is written.
 */

const NAME = /^[A-Z_][A-Z0-9_]*$/;
const ACTIVE = (name: string) => new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=`);
const EXAMPLE = (name: string) => new RegExp(`^\\s*#\\s*${name}\\s*=`);

/**
 * A value as dotenv reads it back unchanged. Plain when it is safe plain; single-quoted (dotenv
 * takes those literally) when it holds a space, a `#` that would start a comment, or a quote.
 */
export function envValue(value: string): string {
  if (/[\r\n]/.test(value)) throw new Error("A value in .env cannot span lines.");
  if (/^[A-Za-z0-9_./:@,+=%~-]*$/.test(value)) return value;
  if (!value.includes("'")) return `'${value}'`;
  if (!value.includes('"') && !value.includes("\\") && !value.includes("$")) return `"${value}"`;
  throw new Error("A value with both kinds of quote cannot be written to .env safely.");
}

/**
 * The file with each named variable set to its value, or removed when the value is null. Names
 * must be plain variable names: anything else is refused rather than written into the file.
 */
export function setEnvValues(text: string, values: Record<string, string | null>): string {
  const lines = text.length ? text.replace(/\r\n/g, "\n").split("\n") : [];
  // A final newline is a terminator, not an empty last line.
  if (lines.at(-1) === "") lines.pop();
  for (const [name, value] of Object.entries(values)) {
    if (!NAME.test(name)) throw new Error(`Not a variable name: ${name}`);
    const active = lines.findIndex((line) => ACTIVE(name).test(line));
    if (value === null) {
      // Every definition goes: a second one would be read once the first was gone.
      for (let index = lines.length - 1; index >= 0; index -= 1) if (ACTIVE(name).test(lines[index]!)) lines.splice(index, 1);
      continue;
    }
    const line = `${name}=${envValue(value)}`;
    if (active >= 0) {
      lines[active] = line;
      // dotenv reads the last definition, so a later one would quietly undo this.
      for (let index = lines.length - 1; index > active; index -= 1) if (ACTIVE(name).test(lines[index]!)) lines.splice(index, 1);
      continue;
    }
    const example = lines.findIndex((candidate) => EXAMPLE(name).test(candidate));
    if (example >= 0) lines.splice(example + 1, 0, line);
    else lines.push(line);
  }
  return lines.length ? `${lines.join("\n")}\n` : "";
}

/**
 * Writes the file whole, through a temporary file renamed into place, so a crash never leaves
 * half a file of tokens behind. On macOS and Linux only its owner may read it.
 */
export function writeEnvFile(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, text, { encoding: "utf8", mode: 0o600 });
  fs.renameSync(temporary, file);
  if (process.platform !== "win32") fs.chmodSync(file, 0o600);
}

/** Reads the file, changes the named values, and writes it back. */
export function updateEnvFile(file: string, values: Record<string, string | null>): void {
  const current = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  writeEnvFile(file, setEnvValues(current, values));
}
