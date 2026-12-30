# CSV import

Modules: [`src/csv.ts`](../src/csv.ts) (the parser), [`src/testManagement/csvImport.ts`](../src/testManagement/csvImport.ts) (columns, results, the import plan — pure, unit-tested), [`src/testManagement/csv.ts`](../src/testManagement/csv.ts) (the adapter), [`src/scripts/cases-import.ts`](../src/scripts/cases-import.ts) (the command). The full notes are in [CLAUDE.md](../CLAUDE.md) under *CSV import*.

**For a tool QA Compass cannot ask.** TestRail, Zephyr Scale, qTest, a spreadsheet: anything that exports CSV. The exports are read on the user's computer, and every answer says when — an export is a moment, not the tool.

```bash
qa-compass project:init SHOP --csv                                                    # a profile first, if there is none
qa-compass cases:import SHOP cases.csv --runs results.csv --tool TestRail --dry-run   # what it would read, column by column
qa-compass cases:import SHOP cases.csv --runs results.csv --tool TestRail             # keep it
qa-compass cases:import SHOP cases.csv --column stories="Linked issues"               # a column the guess missed
qa-compass cases:import SHOP cases.csv --runs run-14.csv --runs run-15.csv            # one file per run, named after the file
qa-compass cases:import SHOP cases.csv --runs results.csv --result "Retest=fail"      # a team's own result word
```

In the console: add the project as **Another tool** on the setup page, then **Import CSV** beside it. The preview shows the column taken for each field — *guessed*, *from the profile* or *you chose* — and the words of the results with what each counts as; change any of them and preview again. Nothing is kept until **Import**, and a refusal marks the column to change.

How it reads:

- **The cases export** needs a case id, a title and the Jira stories each case covers (any cell holding keys: `SHOP-12, SHOP-15`, or a browse link). A row without an id is a step of the case above it.
- **The results export** needs the case each result is for and the result; the run (cycle, execution) is its own column, or the whole file is one run.
- **Columns** are named on the command line, kept in the profile from the last import, or guessed from common names — and the import prints which, so a wrong guess is visible. The guesses are common names, not knowledge of any tool's export: nobody here has seen every tool's.
- **Results** in common words (`Passed`, `Failed`, `Blocked`, `Untested`, `Not executed` …) count by their outcome; any other word is "other" — run, never a pass — until `--result` says what it means.

Pitfalls:

- An import that would show coverage that is not there is refused: no case naming a story of the project, or results naming none of the cases.
- Without `--runs`, nothing is said about runs — not "never run".
- Every results file of one import is read with the same columns, and the profile remembers them: a file of another shape is refused by name until `--column` says where its fields are.
- Excel's old "CSV" is not UTF-8 and is refused by name: save as "CSV UTF-8".
- A bug that is not a Jira key (another tracker's number) is shown as written and never looked up in Jira.
