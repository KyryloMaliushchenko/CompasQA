# Contributing

Thank you for wanting to improve QA Compass. Bug reports and ideas are welcome as
[issues](https://github.com/KyryloMaliushchenko/CompasQA/issues) — the console's Feedback field
opens one for you. For a security problem, see [SECURITY.md](SECURITY.md) instead: report it
privately.

## Getting set up

```bash
git clone https://github.com/KyryloMaliushchenko/CompasQA.git qa-compass
cd qa-compass
npm install
npm link                 # the `qa-compass` command, from this clone
```

You need Node.js 22 or newer. Your own settings and tokens stay in `~/.qa-compass`, outside the
clone; nothing you do here touches them unless you run a command against your Jira.

To work on the console with hot reload, run `npm run dev` in `console/server` and in
`console/web` (two terminals) and open the dev link `qa-compass console --link` prints
(http://localhost:5273 with the console's key). See
[console/README.md](console/README.md).

## Before you open a pull request

Run the same checks CI runs. None of them needs a Jira site or the network:

```bash
npx tsc --noEmit                         # the agent and the UI suite
npx tsc --noEmit -p console/server       # the console server
npm test                                 # unit tests of the agent
npm test -w console/server               # unit tests of the console server
npm run build -w console/web             # the console page: type-check and build
npm run lint -w console/web              # the page's lint
```

CI runs them on Windows, macOS and Linux, then packs the npm tarball, installs it into an empty
project and runs the CLI from it. If you touch `.claude-plugin/` or a skill, also run
`claude plugin validate .`. A test that depends on the operating system takes the platform as an
argument rather than reading `process.platform`, so it holds on all three.

## How it is built

Three layers, kept apart on purpose — [CLAUDE.md](CLAUDE.md) explains each in detail:

1. **`src/`** — TypeScript that talks to Jira, Confluence, Figma and QMetry and does everything
   deterministic: validation, mapping to ids, rendering. No AI reasoning happens here.
2. **`.claude/skills/`** — the slash commands. Their prompts do the QA reasoning by running the
   `qa-compass` commands and reading what comes back.
3. **`automation/`** — the framework of a team's own Playwright suite.

Plus **`console/`**, the local page: an Express server that runs the agent's commands, and a
React page. Its own rules are in [console/CLAUDE.md](console/CLAUDE.md).

If a prompt would have to get something right by discipline — a required field, an id, an HTML
escape — it belongs in `src/`, where it can be enforced and tested. A new kind of analysis belongs
in a skill.

## Adding a test management tool

An adapter lives in `src/testManagement/` and implements `TestManagementAdapter`; the console and
the skills ask its `can` flags, never which tool it is. If you cannot try it against the real tool,
mark it `maturity: "experimental"` and declare only reads. QA Compass then offers it to a person
only after `qa-compass tool:check` has passed on their own site, so a wrong guess about the API
switches a feature off instead of showing wrong numbers. People who have the tool can send you
what it really answers with `tool:check --shapes` — field names and types, no values. Writes come
once someone has tried the adapter against the tool and it is marked `verified`.

Xray Cloud (`src/testManagement/xray.ts`) is such an adapter: its pure part, `xrayMapping.ts`, is
tested on invented answers, and `xray.test.ts` runs the whole adapter against an in-memory Jira
and Xray. If you have Xray, `tool:check` on your project is the most useful thing you can send.

## Rules that are easy to break

- **Nothing from a real company.** No ticket keys, hosts, field ids, names or screenshots from
  the Jira you work in — not in code, tests, docs or commit messages. Examples use `PROJ-123`,
  `example.com` and `your-team.atlassian.net`.
- **No secrets, anywhere.** Tokens live in `~/.qa-compass/.env`, never in the repository, a test
  or an error message.
- **No shell.** Commands are started with `execFile`/`spawn` and an argument list, so a value can
  never become a command.
- **Read back what you write.** QMetry and Jira answer 2xx for fields they silently ignored;
  every write in `src/` is verified by reading the object back.
- **Anything others can see asks first.** A new command that writes to Jira, QMetry or a shared
  environment gets a rule in `.claude/hooks/guard-commands.mjs`, and never joins the console's
  read-only list.
- **Tests for the pure parts.** Logic goes in a function that takes its inputs and returns a
  result, with a `*.test.ts` beside it (`node:test`); the script around it stays thin.
- **English** in code, comments, docs and commits.

## Commits and pull requests

One change per pull request. The commit's first line says what changes for someone using QA
Compass; the body says why, and what you checked. Update the docs that describe what you changed
(`CLAUDE.md`, `COMMANDS.md`, `SKILLS.md`, a README) in the same commit.

## Releasing (maintainers)

A release is built by `.github/workflows/release.yml`, never on a laptop, through npm's trusted
publishing: no npm token exists, and every version carries a provenance statement naming the
commit it was built from. The workflow only **stages** the version; it becomes public when a
maintainer approves it on npmjs.com with their own second factor, which no workflow can supply.

1. Bump the version in `package.json` and `.claude-plugin/plugin.json` (the workflow refuses a
   tag the two do not both match), merge to `main`.
2. Tag that commit on `main` (`git tag v1.2.3 && git push origin v1.2.3`). A tag on another
   branch, or a pre-release tag, is not released.
3. Approve the run in the `npm` environment. It installs without install scripts, checks the
   dependencies' registry signatures, runs the checks, builds the console page and stages the
   version (`npm stage publish`).
4. Approve the staged version on npmjs.com: **Account settings → Staged Packages → Approve**,
   confirmed with your security key (or `npm stage list qa-compass`, then
   `npm stage approve <id>`). Until then nobody can install it.

Once, before the first release: npm's trusted publisher for `qa-compass` names this repository,
the workflow `release.yml` and the environment `npm`, and allows `npm stage publish` only — not
`npm publish`. A new trusted publisher has to be used within two days or it expires. The
package's **Publishing access** is set to "Require two-factor authentication and disallow bypass
2fa tokens". On GitHub, the `npm` environment requires the maintainer's approval and accepts only
`v*` tags. If npm will not let a trusted publisher be added before the package exists, publish
the first version by hand (`npm publish` with two-factor authentication), then do the rest.

Actions in the workflows are pinned to a commit, and Dependabot proposes new ones. Keep it that
way: a tag can be moved to other code, a commit cannot.

## License

By contributing, you agree that your contribution is licensed under the [MIT License](LICENSE),
as the rest of QA Compass is.
