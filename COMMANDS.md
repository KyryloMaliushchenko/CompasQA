# Commands at a glance

Eleven slash commands, grouped by where they sit in QA work. Type them in Claude Code with
the ticket key, e.g. `/jira-analyze PROJ-123`.

For what each one does in detail — the rules it follows, what it refuses and why — see
[SKILLS.md](SKILLS.md). This page is the quick reference.

**Easier to read in a browser:** open `COMMANDS.html` next to this file, where the diagram
below is drawn rather than written. It is generated from this file — edit the Markdown and run
`qa-compass docs:html COMMANDS.md` to refresh it.

**Who can start them.** Only `/jira-analyze` can be started by the agent itself (asking
"analyze PROJ-123" in plain words runs it), because it only reads and writes a local report.
Every other command waits for you to type it.

**What stops for confirmation.** Anything other people would see — a filed bug, acceptance
criteria, test cases, a cycle, a test plan, a Jira comment, a run of the UI suite — is
confirmed by you first, and the confirmation says what would be created, not just which
command runs. A hook enforces this whatever a command pre-approves, and it only ever asks; it
never blocks you.

Nothing is created because a previous step finished. A cycle for a story does come with a test
plan — that is the one thing the chain decides for you — but the plan is named after the story and
its folder is still yours to confirm, and an existing plan with that name is reused, never twinned.

---

## How it fits together

Green is a command you type. Amber is work only a person does. Everything else is what ends up
in Jira, QMetry or on your machine.

```mermaid
flowchart TD
    story(["Jira story"]) --> analyze["/jira-analyze"]
    analyze --> report[("~/.qa-compass/analyses/KEY.html<br>questions, contradictions,<br>test cases, run checklist")]
    report --> ba{{"You review the findings<br>with the BA / PO"}}
    ba -->|"acceptance criteria are missing"| acdraft["/ac-draft"]
    acdraft --> acfield[("Acceptance criteria in Jira")]
    acfield --> ba

    ba -->|"requirements agreed"| create["/qmetry-create-tests"]
    create --> cases[("Test cases in QMetry<br>linked to the story")]
    cases --> cycle["/test-cycle"]
    cycle --> plancycle[("Test plan + test cycle")]
    plancycle --> c1[("Comment on the story,<br>checklist into the QA sub-task")]

    c1 --> manual{{"You run the cycle<br>by hand in QMetry"}}
    manual -->|"a case fails"| bug["/bug-report"]
    bug --> jirabug[("Bug in Jira, linked<br>to the execution")]
    jirabug --> manual

    manual --> runreport["/test-run-report"]
    runreport --> c2[("Comment with the result:<br>counts, bugs, who ran it")]

    release(["Tickets of a release"]) --> scope["/regression-scope"]
    scope --> tiers[("Tiered scope<br>proposal")]
    tiers --> cycle

    classDef cmd fill:#2F6F6B,stroke:#255853,color:#ffffff,font-weight:600
    classDef human fill:#B8792A,stroke:#95611f,color:#ffffff,font-weight:600
    classDef data fill:#E4EFEE,stroke:#8FB3B0,color:#1B1F1E
    classDef input fill:#F1EFE8,stroke:#C9C4B5,color:#1B1F1E

    class analyze,acdraft,create,cycle,bug,runreport,scope cmd
    class ba,manual human
    class report,acfield,cases,plancycle,c1,jirabug,c2,tiers data
    class story,release input
```

The commands outside this picture are the ones you reach for when you need them, not at a fixed
point in the flow: `/jira-analyze-deep` and `/jira-analyze-epic` instead of `/jira-analyze`,
`/confluence-search`, and `/automate-case` for a case the UI suite's owner approved.

## The chain for one story

The four steps that take a story from requirements to a reported test run. Each step is a
separate command, so you can stop, change the plan, or do a step by hand at any point.

| Step | Command | What you get |
|---|---|---|
| 1 | `/jira-analyze PROJ-123` | Open questions and contradictions, a QMetry-ready test case table, and a run checklist of the checks that are not test cases — saved as a local HTML report |
| 2 | `/qmetry-create-tests PROJ-123` | Those test cases created in QMetry, in the folder you name, linked to the ticket, in the project's default review status |
| 3 | `/test-cycle PROJ-123` | A test plan and a test cycle holding those cases, linked to the story, and a comment on the story |
| 4 | `/test-run-report PROJ-TR-12` | After you have run the cycle by hand: the result commented on the story and the QA execution sub-task, with the HTML test report attached to each |

Steps 2–4 are optional and asked for one at a time — nothing is created because the previous
step finished.

---

## Requirements

| Command | Arguments | What it does | What it writes |
|---|---|---|---|
| `/jira-analyze` | `<ISSUE-KEY> [questions]` | The default review: open questions, contradictions, a QMetry-ready test case table and a run checklist of what the table cannot hold. `questions` prints the questions alone, for a quick pass over several tickets | A local report in `~/.qa-compass/analyses/` |
| `/jira-analyze-deep` | `<ISSUE-KEY>` | The full review: functional requirements, negative and boundary cases, roles, API and integration considerations, recommendations for BA/PM. Holds the analysis method the other two follow | A local report |
| `/jira-analyze-epic` | `<EPIC-KEY> ["words"]` | Sibling stories of an epic reviewed together — including the contradictions *between* stories that a one-ticket review cannot see | A local report |
| `/ac-draft` | `<ISSUE-KEY>` | Drafts missing acceptance criteria in the team's Given/When/Then shape; undecided behaviour is marked PROPOSED rather than invented | The ticket's AC field, after you approve |

## Test cases and runs

| Command | Arguments | What it does | What it writes |
|---|---|---|---|
| `/qmetry-create-tests` | `<ISSUE-KEY>` | Creates the analysed test cases in QMetry: dry-run first, duplicate check against the ticket, the folder given as a pasted URL, every link read back, each case left in the project's default review status. Creates the story's two QA sub-tasks when they are missing, where the project keeps that convention, assigned to you and in progress | Test cases in QMetry; the QA design and execution sub-tasks, titled as the project's profile says; a report on the design one, which is then moved to Done |
| `/test-cycle` | `<STORY-KEY>`, or a tier from `/regression-scope`, or test case keys | Builds a test cycle — for one story (always inside a test plan, linked to the story and its QA sub-task, both commented on the story) or from an agreed regression scope, where it asks whether a plan is wanted | A cycle, its test plan, and a comment on the story naming both with their links |
| `/test-run-report` | `<CYCLE-KEY>` | After a manual run: reads the result per case, checks failed cases against the bugs linked to them, and reports the counts, who executed it and when | A comment and the HTML report on the story and the QA execution sub-task |
| `/regression-scope` | `<KEY> [<KEY> …]` | Turns the tickets of a release into a tiered regression scope. Lists tickets with **zero** test cases first, excludes Outdated cases, sizes the run in cases rather than invented hours | Nothing — it proposes; `/test-cycle` creates |

## Defects

| Command | Arguments | What it does | What it writes |
|---|---|---|---|
| `/bug-report` | `<what went wrong>` | Turns an observation into a report worth filing: separates what you saw from what you concluded, insists on reproducibility, searches for duplicates, never invents a reproduction step, and refuses a report that is still too thin | A Jira bug, after you approve |

## Automation

| Command | Arguments | What it does | What it writes |
|---|---|---|---|
| `/automate-case` | `<PROJ-TC-…>` | Turns one QMetry case the UI suite's owner approved into a Playwright test — or, when a test already checks all of it, into that test's `case` annotation — and proves it with three runs, retries off. Refuses a case that was not approved | A test in `automation/e2e/`, left for you to read and commit |

## Other

| Command | Arguments | What it does | What it writes |
|---|---|---|---|
| `/confluence-search` | `<ISSUE-KEY>` or a phrase | Searches Confluence and shows each page's age, because wiki pages go stale quietly and age is the main signal of whether to trust a page. Deliberately outside ticket analysis — it never overrides the ticket | Nothing |

---

## Notes that save time

- **Any Jira project.** The project comes from the ticket key, its settings from
  `projects/<KEY>.json`. A project without a profile is refused with the command that creates
  one (`qa-compass project:init <KEY>`) rather than being served another project's ids.
- **Your reports stay yours.** They are saved in `~/.qa-compass/analyses`, outside the tool and outside git.
- **A tool QA Compass cannot ask is read from its exports.** `qa-compass cases:import PROJ cases.csv
  --runs results.csv` reads a CSV export of the cases (with the stories each covers) and of the
  results; the commands above then see that project's coverage and runs as of the import, and say so.
  Import again when the exports change — or from the console's setup page, **Import CSV**, which
  previews the columns before it keeps anything.
- **Distinctive phrases search better.** Both `/confluence-search` and the duplicate check in
  `/bug-report` rank poorly on generic two-word queries.
- **A QMetry 2xx means nothing on its own** — it accepts unknown fields and links that matched
  nothing. Everything these commands create is read back before it is reported to you.
