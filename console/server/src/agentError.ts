// The agent's first stderr line, made readable. Its HTTP errors end in the raw response body:
//   HttpError: Jira API (issue PROJ-9) returned 404 : {"errorMessages":["Issue does not exist …"],"errors":{}}
// What Jira or QMetry said is in that body, so it is kept and the JSON around it is dropped:
//   Jira API (issue PROJ-9) returned 404: Issue does not exist …
// Anything that does not have that shape is passed through as it is.
export function readableAgentError(line: string): string {
  const text = line.replace(/^HttpError:\s*/, "");
  const match = text.match(/^(.*?returned \d{3})\s*:\s*(\{.*\})\s*$/);
  if (!match) return text;
  try {
    const body = JSON.parse(match[2]!) as Record<string, unknown>;
    const said = [
      ...(Array.isArray(body["errorMessages"]) ? body["errorMessages"] : []),
      ...Object.values((body["errors"] as Record<string, unknown> | undefined) ?? {}),
      body["errorMessage"],
      body["message"],
    ].filter((value): value is string => typeof value === "string" && value.trim() !== "");
    return said.length ? `${match[1]}: ${said.join(" ")}` : match[1]!;
  } catch {
    return text;
  }
}
