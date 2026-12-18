import fs from "node:fs";
import { savedAnalysisFile } from "../analysisFiles.js";
import { analysisToCsv, readSavedAnalysis } from "../caseExport.js";
import { parseIdList } from "../testcases.js";

/**
 * The test cases a saved analysis suggests, as CSV, one row per step — to import into Xray, Zephyr
 * Scale, TestRail or a spreadsheet. Reads the saved analysis; writes one local file (or stdout).
 *
 *   qa-compass cases:export <STORY-KEY> [--only 1,3] [--out <file> | --out -]
 *
 * Without --out the file goes beside the analysis, as <STORY-KEY>.testcases.csv.
 */
const USAGE = "Usage: qa-compass cases:export <STORY-KEY> [--only 1,3] [--out <file> | --out -]";

function main() {
  const args = process.argv.slice(2);
  const key = args[0]?.toUpperCase();
  if (!key || !/^[A-Z][A-Z0-9]+-\d+$/.test(key)) {
    console.error(USAGE);
    process.exit(1);
  }
  const value = (flag: string) => {
    const index = args.indexOf(flag);
    if (index < 0) return undefined;
    const next = args[index + 1];
    if (next === undefined || (next.startsWith("--") && next !== "-")) throw new Error(`${flag} needs a value. ${USAGE}`);
    return next;
  };
  const onlyArg = value("--only");
  const only = onlyArg === undefined ? undefined : parseIdList(onlyArg, "--only");
  const analysis = readSavedAnalysis(key);
  const csv = analysisToCsv(analysis, only);

  const out = value("--out") ?? savedAnalysisFile(key, "testcases.csv");
  if (out === "-") {
    process.stdout.write(csv);
    return;
  }
  fs.writeFileSync(out, csv, "utf8");
  const count = only?.length ?? analysis.testCases.length;
  console.log(`${count} test case${count === 1 ? "" : "s"} of ${key} written to ${out}`);
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
