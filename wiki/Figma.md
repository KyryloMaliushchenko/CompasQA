# Figma

Module: [`src/skills/figma.ts`](../src/skills/figma.ts). Command: [[Commands#Figma]].

- `parseFigmaUrl()` extracts `fileKey`/`nodeId` from a pasted Figma URL: `/design/`, `/file/`, `/proto/`, `/board/` and branch links (the branch key is rendered), node ids with a dash or an encoded colon (`12%3A34`), converted to the colon the API expects.
- `fetchFigmaFrameImage()` renders that node to PNG via the Images API and saves it locally so Claude can view it directly (vision).
- The token needs specifically the **"File content: Read"** scope — narrower/default scopes return 403 on this exact endpoint.

## Policy: consent only

Per project rule (baked into `jira-analyze-deep`, inherited by `jira-analyze` — see [[Skills]]), a Figma link found in a ticket is **never rendered automatically** — always ask the user first, since rendering spends their Figma API quota and isn't always needed. The same applies to images attached to a Jira ticket (`qa-compass jira:attachment`, see [[Jira]]).

## Related

- [[Jira]] — where the design link usually comes from
- [[Gotchas]]
