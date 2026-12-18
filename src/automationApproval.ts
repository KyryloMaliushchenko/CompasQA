/**
 * Which test cases get automated: proposed by anyone, decided by the suite's owner.
 *
 * Two stores, each for what it is good at:
 *
 * - QMetry's own "Automated" field carries the proposal, because it is the one place every
 *   tester's console and QMetry itself can see. "In progress" means *proposed — waiting for the
 *   owner*: "To be automated" could not mean that, since the analysis sets it by default and most
 *   existing cases already carry it. "Automated" means a test exists; "No automation" means somebody
 *   decided against it.
 * - `automation/approved.json`, in this repository, carries the owner's yes. A QMetry field can be
 *   changed by anyone with access; this file changes only through a commit, which is what makes
 *   "only the owner approves" true rather than a hidden button. It is also what `/automate-case`
 *   checks before writing a test.
 *
 * The pure parts are here and tested; the commands do the reading and writing.
 */
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import type { ProjectProfile } from "./projects.js";
import { searchQMetryTestCasesByOption } from "./skills/qmetry.js";

/** What a project's automation flow needs, or null where the project has none. */
export interface ProjectAutomation {
  owner: string;
  ownerName: string;
  projectId: number;
  fieldId: string;
  inProgress: number;
  automated: number;
  noAutomation: number;
}

export function automationOf(project: ProjectProfile): ProjectAutomation | null {
  const field = project.qmetry?.fields.automated;
  if (!project.automation || !project.qmetry || !field) return null;
  const option = (name: string) => field.values[name];
  const [inProgress, automated, noAutomation] = [option("In progress"), option("Automated"), option("No automation")];
  if (inProgress === undefined || automated === undefined || noAutomation === undefined) return null;
  return {
    owner: project.automation.owner,
    ownerName: project.automation.ownerName,
    projectId: project.qmetry.projectId,
    fieldId: field.id,
    inProgress,
    automated,
    noAutomation,
  };
}

export const APPROVED_FILE = fileURLToPath(new URL("../automation/approved.json", import.meta.url));

export interface Approval {
  /** Atlassian account id of whoever approved — the owner at the time. */
  by: string;
  at: string;
}

export type ApprovedCases = Record<string, Approval>;

/** Where one case stands in the flow, as the console shows it. */
export type AutomationState = "proposed" | "approved" | "automated";

export function readApproved(file = APPROVED_FILE): ApprovedCases {
  if (!fs.existsSync(file)) return {};
  const parsed: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
  const approved = (parsed as { approved?: unknown })?.approved;
  if (!approved || typeof approved !== "object") return {};
  return Object.fromEntries(
    Object.entries(approved as Record<string, unknown>).filter(
      (entry): entry is [string, Approval] =>
        typeof (entry[1] as Approval)?.by === "string" && typeof (entry[1] as Approval)?.at === "string",
    ),
  );
}

export function writeApproved(approved: ApprovedCases, file = APPROVED_FILE): void {
  const sorted = Object.fromEntries(Object.entries(approved).sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true })));
  fs.writeFileSync(file, `${JSON.stringify({ approved: sorted }, null, 2)}\n`, "utf8");
}

/**
 * The state of each case that is anywhere in the flow. A case QMetry calls "Automated" is
 * automated whatever the file says; one in "In progress" is approved once the owner said so, and
 * proposed until then. Everything else — empty, "To be automated", "No automation" — is not in
 * the flow and is left out.
 */
export function automationStates(
  inProgress: string[],
  automated: string[],
  approved: ApprovedCases,
): Record<string, AutomationState> {
  const states: Record<string, AutomationState> = {};
  for (const key of inProgress) states[key] = approved[key] ? "approved" : "proposed";
  for (const key of automated) states[key] = "automated";
  return states;
}

export type AutomationAction = "propose" | "withdraw" | "approve" | "decline" | "mark-automated";

/**
 * Why an action may not be taken on a case, or null when it may. Proposing and withdrawing are
 * anyone's; approving, declining and marking automated are the owner's. A case already automated
 * is out of reach of all of them — taking a test back out is a change to the suite, made there. A
 * case the owner has approved can no longer be withdrawn by somebody else: only the owner can
 * change their mind. Only an approved case is marked automated: the approval is what says a test
 * was wanted, and the command checks separately that a committed test carries the case.
 */
export function refusal(
  action: AutomationAction,
  state: AutomationState | null,
  isOwner: boolean,
): string | null {
  if (state === "automated") return "it is already automated";
  if ((action === "approve" || action === "decline" || action === "mark-automated") && !isOwner) return "only the suite's owner decides";
  if (action === "mark-automated" && state !== "approved") return state === "proposed" ? "it has not been approved" : "it has not been proposed";
  if (action === "approve" && state !== "proposed") return state === "approved" ? "it is already approved" : "it has not been proposed";
  if (action === "withdraw" && state === "approved" && !isOwner) return "the owner has approved it";
  if (action === "withdraw" && state === null) return "it has not been proposed";
  if (action === "propose" && state !== null) return `it is already ${state}`;
  return null;
}

/**
 * Where one case stands, read from QMetry and the approvals file: "Automated" wins, "In progress"
 * is approved or proposed by the file, anything else is not in the flow (null).
 */
export async function automationStateOf(
  automation: ProjectAutomation,
  key: string,
  approved: ApprovedCases,
): Promise<AutomationState | null> {
  const wanted = key.toUpperCase();
  const has = async (option: number) =>
    (await searchQMetryTestCasesByOption(automation.projectId, automation.fieldId, option, { key: wanted }, "summary")).some(
      (testCase) => testCase.key.toUpperCase() === wanted,
    );
  if (await has(automation.automated)) return "automated";
  if (await has(automation.inProgress)) return approved[wanted] ? "approved" : "proposed";
  return null;
}
