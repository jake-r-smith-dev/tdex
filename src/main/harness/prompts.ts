import type { PlanStep, RunnerId } from '../../shared/types'

/**
 * The prompt templates that enforce TDD discipline on whichever agent is
 * driving. tdex independently verifies everything these prompts claim to
 * produce — the prompts steer, the orchestrator proves.
 */

export function buildPlanPrompt(opts: {
  feature: string
  runner: RunnerId
  feedback?: string
  /** Ask the agent how to launch the project's dev server (UI screenshots are on). */
  wantDevServer?: boolean
}): string {
  const revision = opts.feedback
    ? `\nThe user reviewed your previous plan and requested changes:\n<feedback>\n${opts.feedback}\n</feedback>\nProduce a revised plan that addresses the feedback.\n`
    : ''
  const devServer = devServerSection(opts.wantDevServer)
  const devServerField = devServerJsonField(opts.wantDevServer)
  const previewField = previewJsonField(opts.wantDevServer)
  return `You are the planning agent inside tdex, a strictly test-driven development IDE. The user wants this feature:

<feature>
${opts.feature}
</feature>
${revision}
Explore the project first if you need context, then produce a TDD plan: an ordered list of small, independently-testable behaviors. Each step will become exactly ONE ${opts.runner} test, written and proven to fail BEFORE any implementation.

Rules:
- Order steps so earlier tests never depend on later implementations.
- Each step is one observable behavior, small enough for a single focused test.
- Prefer 3-8 steps. Split anything that needs more than one assertion theme.
- Do NOT write any code or modify any files in this phase.
${devServer}
Respond with ONLY this JSON object (no prose before or after, no code fences):
{"summary": "<markdown overview of the approach: what will be built, key design decisions, files likely touched. 3-10 sentences>", "steps": [{"id": "step-1", "title": "<the behavior, e.g. 'parses an empty list to []'>", "testName": "<suggested test name>", "rationale": "<one sentence: why this step, in this order>"${previewField}}]${devServerField}}`
}

function devServerSection(want?: boolean): string {
  return want
    ? `
The user enabled before/after UI screenshots, so tdex needs to render this app in a browser. While exploring, work out how the project serves its UI during development (package.json scripts, README, framework config) and report it in the "devServer" JSON field: "command" is the shell command tdex should run from the project root to start the dev server (e.g. "npm run dev"); "url" is the local URL it serves once ready (e.g. "http://localhost:5173"). tdex starts the command itself and reads the ACTUAL serving URL from its output — other apps may occupy the default port, so the command matters more than the url. Do not start the server yourself. If the project has no browser-viewable UI, use "devServer": null.

For each step whose change will be visible in the browser, also add a "preview" field to that step: "path" is the route where the change shows up (e.g. "/settings"), "selector" is a CSS selector for the element to focus the screenshot on (e.g. "#todo-list"). tdex navigates there, scrolls the element into view and crops the capture to it. Omit "preview" (or either field) when unsure — tdex falls back to a full-page capture of the root URL.
`
    : ''
}

function devServerJsonField(want?: boolean): string {
  return want ? ', "devServer": {"command": "<dev server command>", "url": "<local URL>"}' : ''
}

function previewJsonField(want?: boolean): string {
  return want
    ? ', "preview": {"path": "<route, optional>", "selector": "<CSS selector, optional>"}'
    : ''
}

export function buildRefactorPlanPrompt(opts: {
  request: string
  feedback?: string
  /** Ask the agent how to launch the project's dev server (UI screenshots are on). */
  wantDevServer?: boolean
}): string {
  const revision = opts.feedback
    ? `\nThe user reviewed your previous plan and requested changes:\n<feedback>\n${opts.feedback}\n</feedback>\nProduce a revised plan that addresses the feedback.\n`
    : ''
  return `You are the planning agent inside tdex, a strictly test-driven development IDE. The user wants a REFACTOR — no new behavior:

<request>
${opts.request}
</request>
${revision}
Explore the project first, then produce a refactor plan: an ordered list of bite-size, behavior-preserving changes. tdex applies one step at a time and re-runs the WHOLE existing test suite after each — the suite is the safety net, so it must stay green after every single step.

Rules:
- Each step must be bite-size: small enough to review in one sitting and safe to apply on its own.
- Order steps so the codebase is consistent and the suite is green after each one.
- Behavior must not change at any point. Renames, extractions, dedupe, dead-code removal, simplification — yes; features and bug fixes — no.
- Prefer 2-8 steps. Split anything that touches many files into several steps.
- Do NOT write any code or modify any files in this phase.
${devServerSection(opts.wantDevServer)}
Respond with ONLY this JSON object (no prose before or after, no code fences):
{"summary": "<markdown overview: what gets cleaner, the riskier spots, files touched. 3-10 sentences>", "steps": [{"id": "step-1", "title": "<the change, e.g. 'extract date helpers into utils/dates.ts'>", "rationale": "<one sentence: why this step, in this order>"${previewJsonField(opts.wantDevServer)}}]${devServerJsonField(opts.wantDevServer)}}`
}

export function buildRefactorStepPrompt(opts: {
  step: PlanStep
  index: number
  total: number
  feedback?: string
}): string {
  const revision = opts.feedback
    ? `\nThe user reviewed your previous attempt at this step and requested changes:\n<feedback>\n${opts.feedback}\n</feedback>\nRevise accordingly.\n`
    : ''
  return `REFACTOR session — step ${opts.index + 1} of ${opts.total}: "${opts.step.title}"
Rationale: ${opts.step.rationale}
${revision}
Apply exactly this ONE bite-size refactor step now.

Hard rules:
- Behavior must NOT change. Do not add features, fix bugs, or alter what any test asserts.
- Keep the change small and focused on this step — resist improving unrelated code you happen to see.
- You may move or rename test code together with the code it tests, but every assertion stays identical.
- Every test must remain green. tdex runs the full suite afterwards and shows the user the proof.

When done, respond with ONLY this JSON (no prose, no fences):
{"notes": "<one sentence: what this step changed>"}`
}

export function buildDevServerDebugPrompt(error: string): string {
  return `tdex tried to verify UI screenshots using the devServer details from your plan, but the check failed:
<error>
${error}
</error>
Debug this with read-only exploration. Consider: is the command right for this project? Is the URL or port wrong (something else may be running there — check the page evidence above if present)? Does the app crash or render an empty shell (see console errors in the evidence)? Does the dev server need extra flags (e.g. a fixed port or --host)?

Respond with ONLY this JSON (no prose, no fences):
{"devServer": {"command": "<corrected shell command>", "url": "<corrected local URL>"}, "notes": "<one sentence: your diagnosis>"}
If screenshots cannot work for this project, use "devServer": null and explain why in notes.`
}

export function buildStrictJsonRetryPrompt(): string {
  return `Your previous reply could not be parsed as JSON. Respond again with ONLY the JSON object requested — no prose, no markdown, no code fences. Start your reply with { and end it with }.`
}

export function buildRedPrompt(opts: {
  step: PlanStep
  index: number
  total: number
  runner: RunnerId
  feedback?: string
}): string {
  const revision = opts.feedback
    ? `\nThe user reviewed your previous attempt at this test and requested changes:\n<feedback>\n${opts.feedback}\n</feedback>\nRevise the test accordingly (you may rewrite or replace it).\n`
    : ''
  return `TDD RED phase — step ${opts.index + 1} of ${opts.total}: "${opts.step.title}"
Suggested test name: "${opts.step.testName}"
Rationale: ${opts.step.rationale}
${revision}
Write exactly ONE new ${opts.runner} test that specifies this behavior.

Hard rules:
- Create or modify TEST files only. Do NOT implement the behavior itself.
- If the module under test does not exist yet, create the smallest possible stub (e.g. an exported function that throws or returns undefined) so the test fails on its ASSERTION, not on a missing import. Stubs must contain no real logic.
- The test MUST fail right now — tdex will run it and prove the failure to the user before you are allowed to implement anything.
- Follow the project's existing test conventions, file layout and naming.
- One test only. Do not add extra tests, describe blocks full of cases, or speculative coverage.

When done, respond with ONLY this JSON (no prose, no fences):
{"testFile": "<path of the test file relative to the project root>", "testName": "<the exact test name as the runner will report it>", "notes": "<one sentence: what the test asserts>"}`
}

export function buildGreenPrompt(opts: {
  testFile: string
  testName: string
  failureExcerpt: string
  feedback?: string
}): string {
  const revision = opts.feedback
    ? `\nThe user reviewed your previous implementation and requested changes:\n<feedback>\n${opts.feedback}\n</feedback>\n`
    : ''
  return `TDD GREEN phase. The failing test was approved by the user:
- Test file: ${opts.testFile}
- Test name: "${opts.testName}"
- Proven failure output:
<failure>
${opts.failureExcerpt}
</failure>
${revision}
Make this test pass with the SMALLEST change that could possibly work.

Hard rules:
- Do NOT modify the test file. The test is the specification.
- Do NOT implement beyond what this exact test requires — no extra features, no configuration options, no speculative generality. Hard-coding is acceptable if the test permits it; later tests will force the generalisation.
- Keep every previously passing test green. tdex will run the full suite to check.

When done, respond with ONLY this JSON (no prose, no fences):
{"notes": "<one sentence: the minimal change you made>"}`
}

export function buildGreenRetryPrompt(opts: {
  reason: 'still-failing' | 'regression'
  outputExcerpt: string
}): string {
  const intro =
    opts.reason === 'still-failing'
      ? 'tdex ran the target test after your change and it STILL FAILS:'
      : 'tdex ran the full test suite after your change and you broke previously passing tests:'
  return `${intro}
<output>
${opts.outputExcerpt}
</output>
Fix the implementation. Remember: do NOT modify any test file; make the smallest change that makes the target test pass while keeping the rest of the suite green.

When done, respond with ONLY this JSON (no prose, no fences):
{"notes": "<one sentence: what you fixed>"}`
}

export function buildRefactorPrompt(opts: { notes?: string; feedback?: string }): string {
  const userNotes = opts.notes
    ? `The user asked for this refactor focus:\n<notes>\n${opts.notes}\n</notes>\n`
    : 'The user did not give a specific focus — use your judgment on the code written in this cycle.\n'
  const revision = opts.feedback
    ? `\nThe user reviewed your previous refactor and requested changes:\n<feedback>\n${opts.feedback}\n</feedback>\n`
    : ''
  return `TDD REFACTOR phase. All tests are green and the user chose to refactor before moving on.
${userNotes}${revision}
Improve the code written in this cycle (and code it closely touches) WITHOUT changing behavior:
- Remove duplication, improve names, simplify structure, extract well-named helpers.
- You may refactor test code for readability, but do NOT change what any test asserts.
- Every test must remain green. tdex will run the full suite and prove it to the user.

When done, respond with ONLY this JSON (no prose, no fences):
{"notes": "<short summary of the refactor>"}`
}

export function buildRefactorFixPrompt(outputExcerpt: string): string {
  return `tdex ran the full suite after your refactor and tests are now FAILING:
<output>
${outputExcerpt}
</output>
A refactor must never change behavior. Fix the code so all tests pass again without changing what any test asserts.

When done, respond with ONLY this JSON (no prose, no fences):
{"notes": "<what you fixed>"}`
}

/** Trim runner output for inclusion in prompts. */
export function excerpt(s: string, max = 3000): string {
  if (s.length <= max) return s
  return s.slice(0, max) + '\n… [truncated]'
}
