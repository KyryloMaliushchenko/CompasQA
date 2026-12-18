import os from "node:os";
import path from "node:path";
import { downloadJiraAttachment } from "../skills/jira.js";

/**
 * Downloads one attachment of a Jira issue so it can be looked at (a screenshot is viewed
 * like any image). Saved outside the repo by default — ticket attachments do not belong in git.
 */
async function main() {
  const [issueKey, filenameOrId, outDirArg] = process.argv.slice(2);

  if (!issueKey || !filenameOrId) {
    console.error(
      'Usage: qa-compass jira:attachment <ISSUE-KEY> "<filename or attachment id>" [out-dir]\n' +
        "The filename is the one shown in the issue's attachments list, or in an [image: <filename>] placeholder.",
    );
    process.exit(1);
  }

  const outDir = outDirArg ?? path.join(os.tmpdir(), "qa-compass-attachments", issueKey);
  const { path: saved, attachment } = await downloadJiraAttachment(issueKey, filenameOrId, outDir);

  console.log(`Saved: ${saved}`);
  console.log(`(${attachment.mimeType}, ${Math.round(attachment.size / 1024)} KB, attached ${attachment.created.slice(0, 10)})`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
