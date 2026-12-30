# Security

QA Compass acts as you: it reads and writes Jira and QMetry, and reads Xray and Figma, with your own credentials,
and it runs Claude Code on text that other people wrote — ticket descriptions, comments,
acceptance criteria. This page says what it can reach, how that is guarded, and how to report a
problem.

## Reporting a vulnerability

Please report it privately, through **Security › Report a vulnerability** on this repository's
GitHub page — not as a public issue. Say what an attacker needs (a ticket they can edit, a page
you visit, access to your machine), what they get, and how to reproduce it. You will get an
answer within a week. Fixes go into the next release; the report is credited unless you would
rather it was not.

Only the latest release is supported.

## What QA Compass can reach

- **Your Jira Cloud site** (and its Confluence), **QMetry** in the region you chose, and
  **Figma** when you ask for a frame — with the tokens in your `.env`. A stored token is sent only
  to the site in `JIRA_BASE_URL` (or a site you gave its own credentials) and to the QMetry
  region you picked; the console never takes an address to send it to.
- **Xray Cloud**, for a project whose profile says so. Its API key (`XRAY_CLIENT_ID`,
  `XRAY_CLIENT_SECRET`) goes only to Xray's own hosts: the profile names a region, and the host
  comes from a fixed list in the code, so a profile someone hands you cannot point it elsewhere.
  The token Xray gives in exchange stays in memory and is never written or printed.
- **CSV exports you import** (`qa-compass cases:import`) are read on your computer and kept in
  `~/.qa-compass/imports`; nothing in them is sent anywhere, apart from the Jira keys of the bugs
  they name, which are looked up on your Jira site. Nothing in a cell is ever evaluated, and a link
  in one is kept only if it is an http(s) address. Imported from the console's setup page, the
  files go from your browser to the console on `127.0.0.1`, which writes them to a folder of their
  own in the system's temp folder (readable by your account only on macOS and Linux), reads them
  and deletes that folder whether the import worked or not. That is the one request the console
  takes a large body for (up to 60 MB of files); every other one is limited to 16 KB, and an upload
  that does not come from the page is refused before it is read.
- **The application under test** and your clone's git remote, for the UI suite only.
- **Nothing else.** No telemetry, no account or server of ours. Feedback from the console opens a
  GitHub issue in your browser, which you read and post yourself.

## How it is guarded

**Your tokens** live in one file, `~/.qa-compass/.env` (written with mode 600 on macOS and
Linux), outside the tool and outside git. Nothing prints them: the setup page reports whether a
token is set, never its value, and a failed request reports the service's answer, never the
request's headers. A Claude Code hook asks before Claude opens or searches a `.env` file — no
command needs to — and in the console's unattended runs that means refused.

**The console** listens on `127.0.0.1` only, so nobody else on the network can reach it. Other
accounts on the same computer can, so it also has a key: `~/.qa-compass/console.key`, 256 random
bits readable by you alone (mode 600 on macOS and Linux; on Windows the file keeps your profile
folder's permissions — you, SYSTEM and Administrators). Its API answers nothing to a browser that
has not been given the key. `qa-compass console` hands it over through a file in that folder that
posts it, so the key never shows on a command line, which other accounts can read, or in the
browser's history. The browser keeps it as an HttpOnly cookie, out of reach of any script.
`qa-compass console --link` prints a link for another browser: whoever has that link can use QA
Compass as you.

Besides the key, the console answers only requests that name it as the page does (a Host check
against DNS rebinding), and every request that changes something must come from the page itself:
a custom header another site cannot send without a CORS preflight that is never approved, and the
page's own Origin. Its Content-Security-Policy allows only its own scripts, and it cannot be
framed. Agent commands are started without a shell, so no value from the page can become a
command.

One limit to know: browsers do not keep cookies apart by port, so the key's cookie also goes to
any other server on `127.0.0.1` that the same browser opens. On a computer you share with people
you do not trust, do not open other local servers' pages in the browser you use for QA Compass.
If you think the key leaked, stop the console, delete `console.key` and start it again: every
browser then has to be given the new one.

**Text other people wrote** is treated as data:

- Saved reports are rendered with everything escaped, and links that are not plain web links are
  dropped. They are served in a script-less sandbox, so even markup that got past the renderer
  cannot run.
- The console's Claude Code runs get only the tools their job needs, with every tool that writes
  to Jira or QMetry removed, and none of the tokens in your `.env` in their environment: the
  QA Compass commands a run starts read the file themselves. What such a run produces is a draft
  for you to apply.
- In your own Claude Code sessions, a hook asks before every command that changes what other
  people see: a bug, a comment, test cases, a cycle, acceptance criteria, a run of the UI suite.
  It asks even when a command was pre-approved, so a ticket cannot talk Claude into a write you
  did not see. A test case is archived only on your explicit word.
- Exported CSV defuses cells that a spreadsheet would run as formulas.

**A tool QA Compass supports as experimental** — built from its documentation by people who could
not try it — only reads, and only what `qa-compass tool:check` (or the console's **Check** button,
which runs it) has passed on your computer. The check is read-only toward the tool and keeps its result in `~/.qa-compass/checks/`, which holds
outcomes, never a credential. Its `--shapes` report describes the answers as field names and
types: no values, no host or query, ids and keys in paths replaced, and a field name that looks
like data or carries digits replaced too. It is written to a file you choose and goes nowhere by
itself; read it before you attach it to anything.

**Production** is refused by the UI suite in code, by the hosts you list in `PRODUCTION_HOSTS`.
Until the list is set, every run is refused.

## What you install

Releases are built by this repository's release workflow through npm's trusted publishing: no
npm token exists that could be stolen, and each version carries a provenance statement naming
the commit and the workflow run it was built from — shown on the version's npm page. A version
without one did not come from that workflow; 0.1.0, the first, was published by hand before the
workflow could be connected, and has none. The workflow can only stage a version: it goes public
when the maintainer approves it on npmjs.com with their security key, so neither a changed
workflow nor someone holding the GitHub account can release on their own. After installing,
`npm audit signatures` in the same project checks the registry's signatures and the provenance
of what you got.

The workflows pin every GitHub Action to a commit. Dependencies install without running their
install scripts, and their registry signatures are checked on every CI run. Dependabot proposes
updates a week after they are released, and a person merges them.

## Out of scope

- Anything that needs control of your machine or your user account already: such an attacker can
  read `.env` directly.
- What your own tokens allow in Jira, QMetry, Xray or Figma: QA Compass can do what you can do.
- Claude Code itself, and Anthropic's handling of what you send it — see Anthropic's own policies.
