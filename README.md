# tdex

**The test-driven agentic IDE.** Red. Green. Refactor. Approved.

tdex is a cross-platform (Windows / macOS) Electron IDE that puts Test-Driven Development at the
center of agentic coding. You describe a feature; your coding agent plans it; then tdex forces the
classic TDD loop — one failing test at a time, with **you approving every step** and **tdex proving
every claim** by actually running your tests.

## The loop

**Step zero — baseline.** Before anything else, tdex runs the existing suite and proves it is
green. A red suite halts the feature: fix it (editor + terminal are built in) and re-check, or
explicitly proceed — in which case those exact failures are tolerated and only *new* failures
count as regressions for the rest of the session.

```
 feature request
       │
       ▼
 ┌──────────┐   you approve   ┌─────────────────────────────────────────┐
 │   PLAN   ├────────────────►│  for each step in the plan:             │
 └──────────┘                 │                                         │
   harness drafts an          │  ┌─────┐ tdex RUNS the test and         │
   ordered list of            │  │ RED │ PROVES it fails — you review   │
   testable behaviors         │  └──┬──┘ the test code and approve      │
   (read-only: it may         │     ▼                                   │
   not edit files)            │  ┌───────┐ harness makes the SMALLEST   │
                              │  │ GREEN │ change; tdex proves the test │
                              │  └──┬────┘ passes AND the whole suite   │
                              │     ▼      stays green — you review     │
                              │  ┌──────────┐ the diff and approve      │
                              │  │ REFACTOR │ tdex asks: refactor now,  │
                              │  └──────────┘ or continue? refactors    │
                              │     proven green, reviewed, approved    │
                              └─────────────────────────────────────────┘
```

Key principle: **tdex never trusts the agent.** Failure is proven by running the test runner and
showing you the real output. Success is proven the same way, plus a full-suite regression run.
File changes are detected by snapshotting the workspace before/after each agent run — not by
believing what the agent says it edited.

## Harnesses

tdex shells out to the agent CLI you already have installed and authenticated — it drives each
vendor's own harness, so your existing plan, login and terms of service apply unchanged.

| Harness        | CLI            | Support                                   |
| -------------- | -------------- | ----------------------------------------- |
| Claude Code    | `claude`       | Tier 1 — stream-json, session resume      |
| Codex          | `codex`        | Tier 1 — JSONL events, session resume     |
| GitHub Copilot | `copilot`      | Tier 2 — experimental, plain-text         |
| Cursor         | `cursor-agent` | Tier 2 — experimental, stream-json        |

During planning the harness is run **read-only** (e.g. `claude --allowedTools Read,Glob,Grep`,
`codex --sandbox read-only`); during red/green/refactor it gets edit permissions but tdex
verifies everything afterwards.

A **model picker** next to the harness selector offers per-harness suggestions (e.g. `fable`,
`opus`, `sonnet` for Claude Code; `gpt-5.5`, `gpt-5.1-codex-max` for Codex) and accepts free text —
the value is passed straight through as the CLI's `--model` flag. Add your own suggestions via
`models` in `~/.tdex/config.json`.

CLI flags drift. You can override any harness command or add flags without waiting for a tdex
release via `~/.tdex/config.json`:

```json
{
  "harnesses": {
    "claude": { "extraArgs": ["--model", "claude-fable-5"] },
    "cursor": { "command": "cursor-agent-nightly" }
  }
}
```

## Test runners

vitest and jest are supported natively. tdex runs them with their JSON reporters
(`vitest --reporter=json`, `jest --json`), parses the results for the proof panels, and shows the
raw output on demand. The runner is auto-detected from the project's `package.json` / config files.

- RED proof: the new test (and only it) is run and must fail — a test that passes, or matches
  nothing, **blocks approval**.
- GREEN proof: the target test must pass, then the **full suite** is run to catch regressions.
  Failures are fed back to the harness automatically (up to 3 attempts) before surfacing to you.
- REFACTOR proof: the full suite must stay green, or approval is blocked.

## Getting started

```sh
npm install
npm run dev        # launch tdex with hot reload
```

Then **Open a project…** (try `examples/demo-todo` — run `npm install` inside it first),
describe a feature, pick a harness, model and runner, and start the cycle.

An integrated terminal (real PTY via `@lydell/node-pty` + xterm.js) lives at the bottom of the
editor — toggle it with the `>_` titlebar button or `` Ctrl+` ``, open multiple tabs with `+`,
and drag its top edge to resize.

Other scripts:

```sh
npm test           # tdex's own unit tests (orchestrator, parsers, snapshotter)
npm run typecheck  # strict TS across main + renderer
npm run build      # production build to out/
npm run smoke      # build + headless launch check
npm run dist       # package installers (electron-builder; Windows NSIS / macOS DMG)
```

## Architecture

```
src/
├── shared/          types + the IPC contract (the TDD protocol)
├── main/            Electron main process
│   ├── tdd/         orchestrator — the TDD state machine (pure, unit-tested)
│   ├── harness/     CLI adapters: claude, codex, copilot, cursor + prompts
│   ├── testrunner/  vitest/jest runners + JSON normalization + detection
│   ├── workspace/   before/after snapshot diffing
│   └── ipc.ts       wires it all to the renderer
├── preload/         contextBridge: typed window.tdex API
└── renderer/        React UI: workbench, Monaco editor/diffs, TDD panel
```

The orchestrator depends only on three injected interfaces (`HarnessLike`, `RunnerLike`,
`WorkspaceLike`), so the whole TDD protocol is unit-tested with fakes — tdex is built test-first
about being test-first.

## Roadmap

- [ ] Harness-side hooks (e.g. Claude Code hooks) to hard-block test edits during GREEN
- [ ] Multiple concurrent feature sessions
- [ ] Coverage deltas per cycle in the green review
- [ ] Mutation-testing spot checks on approved greens
- [ ] More runners (pytest, go test) and more harnesses
