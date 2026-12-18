import { useProject, useProjectByQMetryId } from "../projects.js";
import {
  parseQMetryFolderUrl,
  getQMetryTestCaseFolders,
  findQMetryFolderPathById,
  createQMetryFolder,
} from "../skills/qmetry.js";

async function main() {
  const [folderUrl, subfolderName] = process.argv.slice(2);

  if (!folderUrl) {
    console.error(
      'Usage: qa-compass qmetry:folder "<folder-url-from-QMetry>" ["<sub-folder name>"]\n' +
        "Without the second argument, only shows which folder the URL points to.",
    );
    process.exit(1);
  }

  const { folderId: parentId, projectId, projectKey } = parseQMetryFolderUrl(folderUrl);
  // The link's project selects the profile, and with it the site whose credentials to use.
  const project = projectKey ? useProject(projectKey) : useProjectByQMetryId(projectId);
  if (project.qmetry?.projectId !== projectId) {
    throw new Error(
      `The link is for QMetry project ${projectId}, but projects/${project.key}.json says ${project.qmetry?.projectId ?? "no QMetry"}.`,
    );
  }
  const tree = await getQMetryTestCaseFolders(projectId);
  const parentPath = findQMetryFolderPathById(tree, parentId);

  if (!parentPath) {
    throw new Error(
      `Folder ${parentId} not found in project ${projectId} — the URL may be from a different project.`,
    );
  }

  console.log(`Parent folder: ${parentPath}  (id ${parentId}, project ${projectId})`);

  if (!subfolderName) return;

  const created = await createQMetryFolder(projectId, parentId, subfolderName);
  console.log(`Created: ${parentPath} / ${created.name}`);
  console.log(`folderId: ${created.id}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
