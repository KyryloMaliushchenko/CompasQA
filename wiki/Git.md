# Git

A working glossary, written for this repository and the fact that it may be worked on from
more than one machine. Git only syncs through the remote, so anything not pushed exists on one
disk only.

With more than one GitHub account stored on a machine, Git Credential Manager asks in a window
which one to use — and a command run without a window (Claude Code's shell) fails with
"Cannot prompt". Naming the account in the URL removes the question:
`https://<account>@github.com/<owner>/<repository>.git`.

## Where the code lives

Almost every command simply moves code between four places.

```
┌────────────────┐  git add    ┌──────────┐  git commit  ┌─────────────┐  git push   ┌──────────┐
│  working tree  │ ──────────▶ │  index   │ ───────────▶ │   local     │ ──────────▶ │  GitHub  │
│  (files on     │             │ (staging)│              │   history   │ ◀────────── │ (origin) │
│   disk)        │ ◀─────────────────────────────────────│   (.git)    │  git fetch  │          │
└────────────────┘        git switch / git restore       └─────────────┘             └──────────┘
                                                                 ▲                        │
                                                                 └─────── git pull ───────┘
                                                                     (= fetch + merge)
```

- **Repository** — the project plus its whole history. Physically the `.git` folder; delete it
  and the files remain but the history is gone.
- **Working tree** — the files currently on disk, the only place anything is actually edited.
- **Index (staging area)** — the draft of the next commit. It is why three of five changed
  files can be committed and the other two left alone.
- **`origin`** — the conventional short name for the remote, not a reserved word.

## The verbs

| Command | What it does | Safe? |
| --- | --- | --- |
| `git status` | what is changed, what is staged, which branch | yes |
| `git add <path>` / `git add -A` | put changes into the index; nothing is recorded yet | yes |
| `git commit` | record the index as a point in history, with a message and a hash | yes |
| `git push` | send local commits to GitHub — the only way the work exists elsewhere | yes |
| `git fetch` | learn what is on GitHub **without touching local files** | yes |
| `git pull` | `fetch` + `merge`: bring remote changes into the current branch and files | conflicts possible |
| `git clone <url>` | create a local copy of the repository from scratch | yes |

A **commit** is a snapshot of the whole project plus a message, an author, a date and a link
to its parent. Those parent links are the history. A commit is immutable and is identified by
its hash (for example `88d62df`). It is local until pushed.

## Branches

A **branch** is a moving pointer to a commit — not a folder and not a copy of files. Making a
commit moves the pointer forward.

- **`main`** — the default branch, the main line of this repository.
- **`HEAD`** — where you are now; usually it points at a branch, which points at a commit.
  `git log` shows this as `HEAD -> main`.
- **`git switch <branch>`** (or the older `git checkout <branch>`) — move to another branch.
  Files on disk are **physically replaced** with that branch's version, which is why a folder
  disappears on a branch that does not have it.
- **`git switch -c <name>`** — create a branch and move to it.
- **`git merge <branch>`** — bring another branch into the current one.
- **Fast-forward** — the simplest merge: the branch merely continues the other one, nothing
  happened in parallel, so Git just moves the pointer instead of creating a merge commit.
- **Merge commit** — a commit with **two** parents, created when two branches genuinely
  diverged. This is what a fork in the graph means.
- **Merge conflict** — both sides changed the same lines. Git writes `<<<<<<<`, `=======` and
  `>>>>>>>` markers into the file, you resolve them by hand, then `git add` and `git commit`.
- **`git rebase`** — replay your commits on top of a newer base for a straight history. It
  **rewrites commits**, so never rebase anything already pushed and possibly pulled elsewhere.
- **ahead / behind** — how many commits a branch is in front of or behind its remote.
  `git rev-list --left-right --count main...origin/main` prints both; `0 0` means in sync.

## Looking around (all safe)

```bash
git log --oneline --graph --all --decorate   # the drawn history of every branch
git diff                                     # uncommitted changes
git diff --staged                             # what is in the index
git diff main...HEAD                          # how a branch differs from main
git show <hash>                               # exactly what one commit changed
git blame <file>                              # who wrote each line, and when
```

In VS Code the same thing lives under `Ctrl+Shift+G` → Source Control, including a Graph
section; the current branch is shown in the bottom-left status bar. The `mhutchie.git-graph`
or `eamodio.gitlens` extensions draw a fuller graph. GitHub's own branch and network views
show **pushed** branches only.

## File states

- **tracked** — Git follows the file.
- **untracked** — new, visible to Git but not followed (`??` in `git status`).
- **ignored** — listed in `.gitignore`, deliberately unseen (`!!` in `git status --ignored`).

In this repository `.env`, `playwright/.auth/`, `node_modules/`, `test-results/` and
`playwright-report/` are ignored. They never reach a branch, GitHub or the other machine —
by design, since two of them hold credentials and a live session token.

## Commands that can lose work

| Command | Effect | Risk |
| --- | --- | --- |
| `git restore <file>` | revert a file to the last commit | the changes are gone for good |
| `git reset --hard` | revert the whole working tree | the same, for everything |
| `git commit --amend` | rewrite the last commit | diverges from the remote if already pushed |
| `git push --force` | impose local history on the remote | can erase someone else's commits |
| `git revert <hash>` | undo a commit **with a new commit** | **safe** — the right way to undo pushed work |

## Pull request

A **pull request** is a GitHub feature — a request to merge a branch, with review and
discussion — not a Git concept. For a single-author repository it is optional; this project
merges locally and pushes.

## Working from two machines

The daily cycle matters more here than anywhere else:

```bash
git pull                     # start of the day: take what the other machine pushed
# ... work ...
git add -A
git commit -m "..."
git push                     # so the work does not live on one disk only
```

After a `git pull` brings the UI suite to a machine for the first time, three things are still
missing, because they are deliberately outside Git (see [[Automation]]):

```bash
npm install
npx playwright install chromium
cp .env.example .env         # then fill in the values; the first run signs in by itself
```

Also worth knowing: two machines running the suite against the same environment at the same
time will interfere with each other — the same reason the suite uses `workers: 1`.

## Conventions in this repository

- **Everything that goes into Git is written in English** — commit messages, branch names and
  comments inside tracked files — even though the working language around the project is not.
  The repository is a long-lived shared artefact; a chat is not.
- **Line endings are LF, on disk too.** `.gitattributes` says `eol=lf`, so a Windows checkout
  does not turn the files into CRLF — a script that edits a tracked file would otherwise have to
  normalise line endings, or its patterns would silently fail to match.
- The commit identity is configured per repository, so commits are attributed correctly on a
  machine whose global Git identity belongs to someone else.
