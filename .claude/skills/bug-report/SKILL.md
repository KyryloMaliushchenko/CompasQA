---
description: Turn a rough observation of a failure into a complete, reproducible bug report, and file it once the tester approves
arguments: [what-went-wrong]
argument-hint: <what went wrong>
allowed-tools: Bash(qa-compass jira:bug *) Bash(qa-compass jira:issue *) Bash(qa-compass jira:search-bugs *) Bash(qa-compass paths *) Write Edit(~/.qa-compass/bug-drafts/**)
disable-model-invocation: true
---

## Task

Take what the tester says about a failure — usually a sentence or two, written while
still annoyed at it — and turn it into a report a developer can act on without asking a
single follow-up question.

The most expensive loop in testing is not finding bugs; it is the round trip after a vague
report — *"cannot reproduce"*, *"which environment?"*, *"what did you expect?"* — where a
developer's context switch and a tester's re-investigation are spent days apart. Everything
below exists to prevent that lap.

**But the second most expensive loop is this skill interrogating the tester.** A list of
eight questions in chat is slow to answer, easy to answer partially, and gives the tester
nothing to react to. So: **the draft comes first, always.** Write the whole report from
whatever was said, mark every hole in place, and let the tester correct a document instead
of answering a quiz.

---

## Step 1 — draft immediately, before asking anything

From a single sentence, write the complete JSON. Do not ask a question in chat first. Do
not ask whether the tester wants a draft.

Write it to `<drafts>/<short-slug>.json`, where `<drafts>` is
!`qa-compass paths bugDrafts` — a personal folder in your QA Compass folder, outside this tool
and outside git, like your saved analyses — and then show it:

```
qa-compass jira:bug <drafts>/<slug>.json --dry-run
```

The dry run renders an **incomplete** draft too: the whole report as it stands, then the
list of what still blocks it. Show that output as it is, not a summary of it.

Then say in one line what the tester should do: answer the blocking questions here, or edit
the file directly — whichever they prefer. Update the draft, re-run the dry run, repeat
until nothing blocks. Each pass should get shorter.

## The three markers

Every fact you do not have becomes a marker inside the value, in the sentence that makes it
answerable — not a missing key, and not a question in chat.

| Marker | Means | Blocks filing | Example |
|---|---|---|---|
| `[NEEDED: …]` | A fact only the tester has. Phrased as the question that gets it. | **Yes** | `Open Product Page [NEEDED: which id?]` |
| `[ASSUMED: …]` | Filled in from context, with the basis stated. | No | `Chrome 131 [ASSUMED: the browser you were in]` |
| `[UNVERIFIED]` | Deliberately recorded as not checked. | No | `another browser [UNVERIFIED]` |

`[ASSUMED: …]` is removed once the tester confirms it. `[UNVERIFIED]` **stays in the
ticket**: "we did not check another browser" is information, and a report that quietly omits
it implies a check that never happened.

`src/validation.ts` enforces this everywhere, so a `[NEEDED: …]` cannot reach Jira through
any command. **Never delete a marker to get past the gate, and never turn one into a guess.**

## What may be assumed, and what never may

An assumption the tester can see and correct costs one line of their attention. An invented
fact costs a "cannot reproduce" round trip days later. That asymmetry is the whole rule.

**Always `[NEEDED]`, never assumed:**

- `expected` **and where the expectation comes from** — a ticket's AC, a spec, or "it worked
  before". An expected result the tester never stated is the single most common reason a bug
  is closed as *works as designed*.
- Reproducibility — how many times out of how many attempts.
- What isolation was actually tried, and what it showed.
- Any evidence that was not actually captured.
- The specific data: product, order, account, tenant, ids. A real id is reproducible;
  "a product page" is not.
- Whether it is a regression, and when it was last known good.

**May be `[ASSUMED]`:**

- The environment, from `.env`, the project profile and today's date.
- `projectKey`, from the ticket key the tester mentioned.
- The navigation steps that obviously precede the failure ("Open the template", "Press Save").
- A proposed title, severity and priority — a proposal to argue with beats a blank.

## Step 2 — say what kind of thing this is

Filing the wrong thing as a bug wastes triage and buries real defects. State this in one
line beside the draft — the draft is cheap, and the classification is what decides whether it
is ever filed.

| It is actually | Signals | What to do instead |
|---|---|---|
| **A defect** | Behaviour contradicts a stated requirement, or violates a reasonable expectation no one wrote down | File it |
| **A requirements gap** | Nothing defines the correct behaviour; the AC is silent | Raise it on the story — a bug report forces a dev to guess the expected result |
| **Works as designed** | Behaviour matches the AC; the tester disagrees with the design | Raise as a change request or discussion, not a defect |
| **Test data / environment fault** | Broken seed data, expired token, environment mid-deploy | Fix the data; file only if the product handles it badly |
| **Already known** | Matches an existing ticket or a documented limitation | Add evidence to the existing ticket |

This often cannot be settled until `expected` is answered — which is exactly why that field
is a blocking `[NEEDED]` rather than something to guess.

## Step 3 — separate what was observed from what was concluded

Testers write conclusions: *"the checkout API is broken"*, *"it doesn't save"*. A wrong conclusion
sends the developer hunting in the wrong place, and hides the evidence that would have pointed
at the right one.

Write `actual` as an observation — what was seen, and where:

> *"the Place order button stayed on the spinner for 5 minutes; `POST /…/orders`
> returned 500 with correlationId 7f3c…"*

Keep the tester's interpretation, but put it under `severity` or a note, marked as
interpretation. Where you cannot tell which parts were observed and which were inferred, that
is a `[NEEDED]` inside `actual` — not a guess either way.

## Step 4 — reduce to a minimal reproduction

A report with nine steps where three suffice makes the defect look narrower than it is and
wastes the developer's time reproducing scenery.

- Strip steps that are not required to trigger the failure. If unsure whether a step matters,
  mark it `[UNVERIFIED]` rather than deleting it.
- State the starting point precisely: a fresh session, or a particular screen.

## Step 5 — evidence appropriate to the defect type

Never claim evidence that has not been captured. What does not exist yet is a `[NEEDED]`
naming what to capture — a draft that tells the tester *which* screenshot to take is worth
more than one that asks for "evidence".

| Defect type | Minimum useful evidence |
|---|---|
| UI | Screenshot or recording, browser + version, console errors |
| API | Request and response including status and body, endpoint, correlation/trace id |
| Data | The record identifiers, before/after state, how it was observed |
| Performance | Timings with the measurement method, what was concurrent |
| Intermittent | Timestamps of each attempt, what differed between them |

Files go onto the ticket with `--attach <file>` (repeatable) when it is filed — a screenshot, a
recording, a HAR. Only list evidence as attached when it is passed that way; the script adds an
"Attached: …" line itself.

**Never paste credentials, tokens or personal data into a ticket.** Redact them, and say that
you did. A HAR exported the default way in older browsers carries the tester's bearer token and
cookies: ask for DevTools → Network → **Export HAR (sanitized)**. The script refuses a HAR with
`Authorization`/`Cookie` values, and any text attachment containing something that looks like a
bearer token or JWT — do not look for a way around that. The dry run reports an unsafe
attachment without refusing to show the draft, so the problem is visible early. If the defect
itself is a security or data-loss issue, say so explicitly and ask the tester how their team
wants it routed before filing — those often have a restricted process.

## Step 6 — write the title so it is useful in a list of fifty

State **what fails, where, under what condition**. Not the area, not the feeling.

- Bad: `Checkout doesn't work`
- Bad: `Place order button bug`
- Good: `Place order stays on the spinner after a declined card, blocking any retry`

The condition is usually the part that is not known yet, so a first-pass title reads
`Place order stays on the spinner [NEEDED: after a declined card only, or always?]`.

One defect per report. If the tester describes two failures, draft two — a combined ticket
gets half-fixed and half-closed.

## Step 7 — severity and priority, separately and with reasons

They are constantly conflated, which is why priority arguments happen. Severity is a property
of the defect; priority is a business decision about urgency. Propose both in the draft, each
with a reason, each `[ASSUMED]` until the tester agrees.

**Severity — impact when it occurs:**

| Level | Meaning |
|---|---|
| Critical | Data loss or corruption, security exposure, or a core flow unusable with no workaround |
| High | Major function broken or blocked; a workaround exists but is costly |
| Medium | Function works incorrectly in a way users will notice; acceptable workaround |
| Low | Cosmetic, or an edge case with negligible impact |

**Priority — urgency to fix**, weighing severity *plus* how often it happens, how many users
are affected, whether a workaround exists, and what is shipping next. Use the project's own
values: `Highest`, `High`, `Medium`, `Low`, `Lowest`.

A rare crash with no workaround and a constant cosmetic glitch may share a severity and must
not share a priority.

## Step 8 — check it is not already reported

Once the draft has enough distinctive wording to search with — which is usually after the first
round of answers, not before — run:

```
qa-compass jira:search-bugs "<distinctive phrase from the failure>" [PROJECT_KEY]
```

Use the same distinctive-wording rule as Confluence search: a specific control name or exact
error text (`"Place order stuck on spinner"`), not generic words (`"checkout"`, `"error"`) — those
match too broadly to tell anything. It searches existing **Bug** issues in the project by free
text across summary, description and comments. Always pass the project the bug belongs to — the
default (`JIRA_PROJECT_KEY`, else the only profile there is) is only a fallback, and a search in the wrong project
finds nothing and proves nothing. A project needs a profile in `projects/<KEY>.json`
(`qa-compass project:init <KEY>`) before bugs can be searched or filed in it; the profile also
selects the right Atlassian site.

Show the tester any candidates with key, status and link:

- If one is clearly the same defect, stop — do not file a new ticket. Tell the tester to add
  this occurrence's evidence to the existing ticket instead, and offer to draft that comment.
  The draft is not wasted: it is what the comment is written from.
- If a candidate is related but not the same defect (same feature, different failure; the story
  it came from), keep going but list it under `relatedIssues`.
- If nothing matches, say so plainly. A search with zero or clearly-unrelated results is not
  proof there is no duplicate — it only means this query didn't find one — so don't oversell a
  clean search as a guarantee.

## Step 9 — file it

When the dry run says `Nothing unanswered — this draft can be filed`, show that final output
and **get explicit approval** — this creates a real ticket their team will see. Only then, with
the same arguments minus `--dry-run`:

```
qa-compass jira:bug <drafts>/<slug>.json [--attach <file>]...
```

Report the key and URL. If they want changes afterwards, say plainly that the ticket already
exists and has to be edited, not re-filed. If the output says the ticket was created but
attaching failed, the ticket exists — tell the tester to attach the files by hand, and never
file it a second time.

The script refuses a report whose `environment`, `steps`, `expected` or `actual` is missing,
blank, a placeholder (`…`, `TBD`, `N/A`, `<hint>`) or still carrying a `[NEEDED: …]`. That gate
is deliberate: those four are exactly what the follow-up questions ask for. Do not work around
it — go and get the answer.

## The JSON

A first-pass draft of "the publish button is disabled on a product page", written before any
question has been answered:

```json
{
  "projectKey": "PROJ",
  "summary": "Publish is disabled on a product page [NEEDED: under what condition — always, or after some action?]",
  "environment": "staging [ASSUMED: from APP_BASE_URL], 2026-10-29, Chrome [ASSUMED: the browser you were in]",
  "preconditions": ["A product [NEEDED: which one — id or name?]"],
  "steps": ["Open the product page", "Look at the Publish control in the action bar"],
  "expected": "[NEEDED: where does 'it should be enabled' come from — a ticket's AC, or it worked before?]",
  "actual": "The Publish control is disabled [NEEDED: truly disabled/aria-disabled, or clickable but does nothing?]",
  "reproducibility": "[NEEDED: how many times out of how many attempts?]",
  "isolation": ["another browser [UNVERIFIED]", "another product page [UNVERIFIED]"],
  "evidence": ["[NEEDED: does a request fire at all, and what does the product GET return?]"],
  "severity": "Medium — the product cannot be published [ASSUMED: guessed from the symptom]",
  "priorityName": "Medium",
  "relatedIssues": [],
  "labels": []
}
```

Everything the tester did say is in it; everything they did not is a question with its own
sentence around it. Angle-bracket values are hints, not content — the script rejects them
unchanged.

## Anti-patterns to refuse

- **Asking questions in chat instead of drafting.** The draft is the question.
- **Deleting a `[NEEDED: …]` marker, or softening it into a guess, to get past the gate.**
- Marking something `[ASSUMED]` that only the tester could know — reproducibility, isolation,
  the expected result, which data was used.
- A root-cause guess in the title (`NullPointerException in SyncService`) when the tester has
  not seen the stack trace — it anchors the investigation on a guess.
- "Doesn't work" as an actual result.
- An expected result with no source, when the AC is silent — that is Step 2's requirements gap.
- Several defects in one ticket.
- Blame, sarcasm, or urgency theatre ("URGENT!!!"). Urgency belongs in priority, with a reason.
