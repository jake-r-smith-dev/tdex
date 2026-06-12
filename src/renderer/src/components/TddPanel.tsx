import { useState } from 'react'
import type { CycleRecord, HarnessId, RunnerId, SessionKind, TddSnapshot } from '@shared/types'
import type { TddCommand, TddCommandPayload } from '@shared/ipc'
import { useStore } from '../store'
import { ActivityFeed } from './ActivityFeed'
import { DiffSet } from './DiffSet'
import { FeedbackActions, Markdown, PhaseBadge, Spinner, TestProof } from './common'
import { MonacoView } from './Monaco'
import { ShotCompare } from './UiShots'

function send(cmd: TddCommand, payload?: TddCommandPayload): void {
  void window.tdex.tddCommand(cmd, payload).catch((err: Error) => {
    useStore.getState().setToast(err.message)
  })
}

export function TddPanel(): React.JSX.Element {
  const snapshot = useStore((s) => s.snapshot)
  const project = useStore((s) => s.project)

  if (!project) return <div className="tdd-panel" />

  return (
    <div className="tdd-panel">
      <div className="tdd-panel-header">
        <span className="tdd-logo">
          <span className="logo-t">t</span>
          <span className="logo-d">d</span>
          <span className="logo-ex">ex</span>
        </span>
        <span className="tdd-panel-title">TDD cycle</span>
        {snapshot && <PhaseChip snapshot={snapshot} />}
      </div>

      <div className="tdd-panel-body">
        {!snapshot || snapshot.phase === 'idle' ? (
          <FeatureForm />
        ) : (
          <ActiveSession snapshot={snapshot} />
        )}
      </div>
    </div>
  )
}

function PhaseChip({ snapshot }: { snapshot: TddSnapshot }): React.JSX.Element {
  const map: Record<string, { tone: 'red' | 'green' | 'blue' | 'purple' | 'gray' | 'amber'; label: string }> = {
    idle: { tone: 'gray', label: 'idle' },
    'verifying-baseline': { tone: 'blue', label: 'baseline check' },
    'baseline-review': { tone: 'amber', label: 'baseline red' },
    planning: { tone: 'blue', label: 'planning' },
    'plan-review': { tone: 'blue', label: 'plan review' },
    'writing-test': { tone: 'red', label: 'red · writing test' },
    'verifying-red': { tone: 'red', label: 'red · proving failure' },
    'red-review': { tone: 'red', label: 'red · review' },
    implementing: { tone: 'green', label: 'green · implementing' },
    'verifying-green': { tone: 'green', label: 'green · proving pass' },
    'green-review': { tone: 'green', label: 'green · review' },
    'refactor-decision': { tone: 'purple', label: 'refactor?' },
    refactoring: { tone: 'purple', label: 'refactoring' },
    'verifying-refactor': { tone: 'purple', label: 'refactor · verifying' },
    'refactor-review': { tone: 'purple', label: 'refactor · review' },
    complete: { tone: 'green', label: 'complete' },
    error: { tone: 'amber', label: 'error' }
  }
  const m = map[snapshot.phase] ?? { tone: 'gray' as const, label: snapshot.phase }
  return <PhaseBadge tone={m.tone}>{m.label}</PhaseBadge>
}

/* ---------------- idle: start a feature ---------------- */

function FeatureForm(): React.JSX.Element {
  const project = useStore((s) => s.project)!
  const refreshHarnesses = useStore((s) => s.refreshHarnesses)
  const [feature, setFeature] = useState('')
  const [harnessId, setHarnessId] = useState<HarnessId | ''>(
    project.harnesses.find((h) => h.available)?.id ?? ''
  )
  const [runnerId, setRunnerId] = useState<RunnerId | ''>(project.runners.detected ?? '')
  const [model, setModel] = useState('')
  const [effort, setEffort] = useState('')
  const [starting, setStarting] = useState(false)
  const [shotsOn, setShotsOn] = useState(() => localStorage.getItem('tdex:shots-on') === 'true')
  const [parallelOn, setParallelOn] = useState(
    () => localStorage.getItem('tdex:parallel-on') === 'true'
  )
  const [vibeOn, setVibeOn] = useState(() => localStorage.getItem('tdex:vibe-on') === 'true')
  const [skipPlanOn, setSkipPlanOn] = useState(
    () => localStorage.getItem('tdex:skip-plan-on') === 'true'
  )
  const [kind, setKind] = useState<SessionKind>('feature')

  const selectedHarness = project.harnesses.find((h) => h.id === harnessId)
  const canStart = feature.trim().length > 0 && harnessId !== '' && runnerId !== '' && !starting

  const start = (): void => {
    if (!canStart) return
    setStarting(true)
    void window.tdex
      .startFeature({
        feature: feature.trim(),
        kind,
        harnessId: harnessId as HarnessId,
        runnerId: runnerId as RunnerId,
        model: model.trim() || undefined,
        effort: effort || undefined,
        uiShots: shotsOn || undefined,
        parallel: parallelOn || undefined,
        vibe: vibeOn || undefined,
        skipPlanReview: skipPlanOn || undefined
      })
      .catch((err: Error) => useStore.getState().setToast(err.message))
      .finally(() => setStarting(false))
  }

  return (
    <div className="feature-form">
      <h2>{kind === 'refactor' ? 'What should we clean up?' : 'What should we build?'}</h2>
      <p className="muted">
        {kind === 'refactor'
          ? 'Describe a refactor. Your harness plans bite-size, behavior-preserving steps — tdex re-runs your whole suite after each one to prove nothing broke.'
          : 'Describe a feature. Your harness plans it, then writes one failing test at a time — tdex proves every red and every green before anything moves forward.'}
      </p>
      <div className="composer">
        <textarea
          className="composer-input"
          placeholder={
            kind === 'refactor'
              ? 'e.g. Extract the date helpers into their own module and simplify TodoList rendering…'
              : 'e.g. Add a priority field to todos: high/normal/low, sorted high-first, defaulting to normal…'
          }
          value={feature}
          onChange={(e) => {
            setFeature(e.target.value)
            const el = e.target
            el.style.height = 'auto'
            el.style.height = `${Math.min(el.scrollHeight, 320)}px`
          }}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault()
              start()
            }
          }}
        />
        <div className="composer-toolbar">
          <div className="composer-controls">
            <select
              title="Session type"
              value={kind}
              onChange={(e) => setKind(e.target.value as SessionKind)}
            >
              <option value="feature">✨ feature</option>
              <option value="refactor">🧹 refactor</option>
            </select>
            <select
              title="Harness"
              value={harnessId}
              onChange={(e) => {
                setHarnessId(e.target.value as HarnessId)
                setModel('') // model and effort lists are per-harness
                setEffort('')
              }}
            >
              <option value="" disabled>
                🤖 harness…
              </option>
              {project.harnesses.map((h) => (
                <option key={h.id} value={h.id} disabled={!h.available}>
                  🤖 {h.label}
                  {h.tier === 2 ? ' (experimental)' : ''}
                  {h.available ? '' : ' — not installed'}
                </option>
              ))}
            </select>
            <input
              className="composer-model"
              title="Model (free text allowed)"
              list="tdex-model-suggestions"
              placeholder="model: default"
              value={model}
              disabled={!selectedHarness}
              onChange={(e) => setModel(e.target.value)}
            />
            <datalist id="tdex-model-suggestions">
              {selectedHarness?.models.map((m) => <option key={m} value={m} />)}
            </datalist>
            <select
              title="Effort"
              value={effort}
              disabled={!selectedHarness || selectedHarness.efforts.length === 0}
              onChange={(e) => setEffort(e.target.value)}
            >
              <option value="">
                {selectedHarness && selectedHarness.efforts.length === 0
                  ? '⚡ n/a'
                  : '⚡ effort: default'}
              </option>
              {selectedHarness?.efforts.map((lvl) => (
                <option key={lvl} value={lvl}>
                  ⚡ {lvl}
                </option>
              ))}
            </select>
            <select
              title="Test runner"
              value={runnerId}
              onChange={(e) => setRunnerId(e.target.value as RunnerId)}
            >
              <option value="" disabled>
                🧪 runner…
              </option>
              <option value="vitest" disabled={!project.runners.available.includes('vitest')}>
                🧪 vitest{project.runners.available.includes('vitest') ? '' : ' — not detected'}
              </option>
              <option value="jest" disabled={!project.runners.available.includes('jest')}>
                🧪 jest{project.runners.available.includes('jest') ? '' : ' — not detected'}
              </option>
            </select>
          </div>
          <button
            className="composer-send"
            disabled={!canStart}
            title="Start TDD cycle (Ctrl+Enter)"
            onClick={start}
          >
            {starting ? 'Starting…' : 'Start TDD cycle ▸'}
          </button>
        </div>
      </div>
      <div className="shots-opt">
        <label className="shots-check">
          <input
            type="checkbox"
            checked={shotsOn}
            onChange={(e) => {
              setShotsOn(e.target.checked)
              localStorage.setItem('tdex:shots-on', String(e.target.checked))
            }}
          />
          📸 Before/after UI screenshots
        </label>
        <label className="shots-check">
          <input
            type="checkbox"
            checked={parallelOn}
            onChange={(e) => {
              setParallelOn(e.target.checked)
              localStorage.setItem('tdex:parallel-on', String(e.target.checked))
            }}
          />
          ⚡ Parallel mode — write the next test while you review
        </label>
        <label className="shots-check" title={vibeOn ? 'Vibe mode already auto-approves the plan' : undefined}>
          <input
            type="checkbox"
            checked={skipPlanOn || vibeOn}
            disabled={vibeOn}
            onChange={(e) => {
              setSkipPlanOn(e.target.checked)
              localStorage.setItem('tdex:skip-plan-on', String(e.target.checked))
            }}
          />
          ⏩ Skip plan review — straight into the first test
        </label>
        <label className="shots-check">
          <input
            type="checkbox"
            checked={vibeOn}
            onChange={(e) => {
              setVibeOn(e.target.checked)
              localStorage.setItem('tdex:vibe-on', String(e.target.checked))
            }}
          />
          😎 Vibe mode — auto-approve every proven gate
        </label>
      </div>
      {vibeOn && (
        <p className="muted shots-hint">
          Vibe mode still proves every red and green — it just stops waiting for your click. tdex
          pauses (and flashes the taskbar) when a proof fails or a judgment call is needed.
        </p>
      )}
      {shotsOn && (
        <p className="muted shots-hint">
          While planning, the harness works out how to launch this app&apos;s dev server; tdex runs
          it and screenshots the app before and after any step that looks like a UI change.
        </p>
      )}
      {project.runners.available.length === 0 && (
        <div className="approve-blocked">
          ⚠ Neither vitest nor jest was detected in this project. Install one to use tdex.
        </div>
      )}
      <button className="link-button" onClick={() => void refreshHarnesses()}>
        Re-detect harnesses
      </button>
    </div>
  )
}

/* ---------------- active session ---------------- */

function ActiveSession({ snapshot }: { snapshot: TddSnapshot }): React.JSX.Element {
  return (
    <>
      <div className="feature-banner">
        <span className="muted">Feature</span>
        <p>{snapshot.featureRequest}</p>
      </div>

      <SessionSettings snapshot={snapshot} />

      {snapshot.plan && <StepList snapshot={snapshot} />}

      {snapshot.vibe && (
        <div className="lookahead-line muted">
          <span>
            😎 Vibe mode — auto-approving proven gates; tdex pauses when it needs you. Turn off in
            session settings to take the wheel.
          </span>
        </div>
      )}

      {snapshot.parallel.lookAhead && <LookAheadLine la={snapshot.parallel.lookAhead} />}

      <PhaseCard snapshot={snapshot} />

      <ActivityFeed entries={snapshot.activity} open={snapshot.busy} />

      {snapshot.phase !== 'complete' && snapshot.phase !== 'error' && (
        <button className="btn btn-danger btn-abort" onClick={() => send('abort')}>
          Abort session
        </button>
      )}
    </>
  )
}

/** Status of the background test being written ahead (parallel mode). */
function LookAheadLine({
  la
}: {
  la: NonNullable<TddSnapshot['parallel']['lookAhead']>
}): React.JSX.Element {
  const text =
    la.status === 'running'
      ? `writing the failing test for step ${la.index + 1} (“${la.title}”) in the background…`
      : la.status === 'ready'
        ? `step ${la.index + 1}'s failing test is ready — finish this step to review it`
        : `look-ahead for step ${la.index + 1} failed; its test will be written normally`
  return (
    <div className="lookahead-line muted">
      {la.status === 'running' && <span className="spinner spinner-sm" />}
      <span>⚡ Look-ahead: {text}</span>
    </div>
  )
}

/**
 * Mid-cycle model/effort control. Changes apply to the NEXT harness run and
 * are only accepted at review gates — the orchestrator rejects them while a
 * step is executing.
 */
function SessionSettings({ snapshot }: { snapshot: TddSnapshot }): React.JSX.Element | null {
  const project = useStore((s) => s.project)
  const info = project?.harnesses.find((h) => h.id === snapshot.harnessId)
  const [model, setModel] = useState(snapshot.model ?? '')
  const [effort, setEffort] = useState(snapshot.effort ?? '')

  if (!info) return null
  const dirty = model.trim() !== (snapshot.model ?? '') || effort !== (snapshot.effort ?? '')

  return (
    <details className="session-settings">
      <summary>
        Session settings
        <span className="session-settings-current">
          {snapshot.model || 'default model'} · {snapshot.effort ? `${snapshot.effort} effort` : 'default effort'}
        </span>
      </summary>
      <div className="session-settings-body">
        <div className="form-row">
          <label>
            Model
            <input
              className="model-input"
              list="tdex-session-model-suggestions"
              placeholder="harness default"
              value={model}
              onChange={(e) => setModel(e.target.value)}
            />
            <datalist id="tdex-session-model-suggestions">
              {info.models.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </label>
          <label>
            Effort
            <select
              value={effort}
              disabled={info.efforts.length === 0}
              onChange={(e) => setEffort(e.target.value)}
            >
              <option value="">
                {info.efforts.length === 0 ? 'not supported' : 'harness default'}
              </option>
              {info.efforts.map((lvl) => (
                <option key={lvl} value={lvl}>
                  {lvl}
                </option>
              ))}
            </select>
          </label>
        </div>
        {snapshot.uiShots.available && (
          <label className="shots-check">
            <input
              type="checkbox"
              checked={snapshot.uiShots.enabled}
              onChange={(e) => send('set-ui-shots', { enabled: e.target.checked })}
            />
            Capture before/after UI screenshots (applies immediately)
          </label>
        )}
        <label className="shots-check">
          <input
            type="checkbox"
            checked={snapshot.parallel.enabled}
            onChange={(e) => send('set-parallel', { enabled: e.target.checked })}
          />
          ⚡ Parallel look-ahead — write the next test while you review
        </label>
        <label className="shots-check">
          <input
            type="checkbox"
            checked={snapshot.vibe}
            onChange={(e) => send('set-vibe', { enabled: e.target.checked })}
          />
          😎 Vibe mode — auto-approve proven gates (acts on the current gate immediately)
        </label>
        <div className="actions-row">
          <button
            className="btn btn-primary"
            disabled={snapshot.busy || !dirty}
            title={snapshot.busy ? 'Wait for the current step to finish' : undefined}
            onClick={() => send('set-model-config', { model: model.trim(), effort })}
          >
            Apply to next run
          </button>
          {snapshot.busy && <span className="muted">Locked while a step is running.</span>}
        </div>
      </div>
    </details>
  )
}

const STEP_STATUS_META: Record<string, { icon: string; label: string }> = {
  pending: { icon: '○', label: 'pending' },
  red: { icon: '●', label: 'red approved — implementing' },
  green: { icon: '✓', label: 'green' },
  refactored: { icon: '✓', label: 'green + refactored' },
  skipped: { icon: '⊘', label: 'skipped' }
}

function StepList({ snapshot }: { snapshot: TddSnapshot }): React.JSX.Element {
  const done = snapshot.cycles.filter(
    (c) => c.status === 'green' || c.status === 'refactored' || c.status === 'skipped'
  ).length
  const sessionOver = snapshot.phase === 'complete' || snapshot.phase === 'error'

  return (
    <div className="step-list">
      <div className="step-list-header">
        <span>Plan</span>
        <span className="step-list-progress">
          {done}/{snapshot.cycles.length}
        </span>
      </div>
      {snapshot.cycles.map((c, i) => {
        const meta = STEP_STATUS_META[c.status] ?? STEP_STATUS_META.pending
        const current = i === snapshot.currentIndex && !sessionOver
        return (
          <div
            key={c.step.id}
            className={`step-row step-${c.status} ${current ? 'step-current' : ''}`}
            title={`${meta.label}${c.step.rationale ? ` — ${c.step.rationale}` : ''}`}
          >
            <span className="step-icon">
              {current && snapshot.busy ? <span className="step-busy-dot" /> : meta.icon}
            </span>
            <span className="step-num">{i + 1}.</span>
            <span className="step-title">{c.step.title}</span>
            {c.status === 'refactored' && <span className="step-tag">refactored</span>}
          </div>
        )
      })}
    </div>
  )
}

function PhaseCard({ snapshot }: { snapshot: TddSnapshot }): React.JSX.Element {
  const cyc = snapshot.cycles[snapshot.currentIndex] as CycleRecord | undefined

  switch (snapshot.phase) {
    case 'verifying-baseline':
    case 'planning':
    case 'writing-test':
    case 'verifying-red':
    case 'implementing':
    case 'verifying-green':
    case 'refactoring':
    case 'verifying-refactor':
      return (
        <div className="card">
          <Spinner label={snapshot.busyMessage ?? 'Working…'} />
        </div>
      )

    case 'baseline-review':
      return <BaselineCard snapshot={snapshot} />

    case 'plan-review':
      return <PlanCard snapshot={snapshot} />

    case 'red-review':
      return cyc ? <RedCard snapshot={snapshot} cyc={cyc} /> : <></>

    case 'green-review':
      return cyc ? <GreenCard snapshot={snapshot} cyc={cyc} /> : <></>

    case 'refactor-decision':
      return <RefactorDecisionCard />

    case 'refactor-review':
      return cyc ? <RefactorReviewCard snapshot={snapshot} cyc={cyc} /> : <></>

    case 'complete':
      return <CompleteCard snapshot={snapshot} />

    case 'error':
      return (
        <div className="card card-error">
          <h3>Something went wrong</h3>
          <pre className="error-text">{snapshot.error}</pre>
          <p className="muted">
            The workspace may contain partial changes — review your VCS diff. You can start a new
            feature from here.
          </p>
          <button className="btn btn-primary" onClick={() => useStore.getState().clearSession()}>
            Start over
          </button>
        </div>
      )

    default:
      return <></>
  }
}

/* ---------------- per-phase cards ---------------- */

function BaselineCard({ snapshot }: { snapshot: TddSnapshot }): React.JSX.Element {
  const run = snapshot.baselineRun
  return (
    <div className="card">
      <div className="card-heading">
        <PhaseBadge tone="amber">BASELINE</PhaseBadge>
        <h3>The existing suite is red</h3>
      </div>
      <p className="muted">
        TDD needs a green starting point — with pre-existing failures, tdex cannot prove that a red
        test fails because of missing behavior, or that the suite stayed green afterwards. Fix the
        suite (the editor and terminal are right here), then re-check. Or proceed anyway: tdex will
        tolerate exactly these failures and only flag <em>new</em> ones as regressions.
      </p>
      {run && (
        <TestProof
          title={`Existing suite: ${run.failed} failing of ${run.total}`}
          run={run}
          expect="pass"
        />
      )}
      <div className="actions-row">
        <button className="btn btn-primary" disabled={snapshot.busy} onClick={() => send('retry-baseline')}>
          Re-check suite
        </button>
        <button className="btn btn-ghost" disabled={snapshot.busy} onClick={() => send('accept-baseline')}>
          Proceed anyway (tolerate these failures)
        </button>
      </div>
    </div>
  )
}

function PlanCard({ snapshot }: { snapshot: TddSnapshot }): React.JSX.Element {
  const plan = snapshot.plan!
  return (
    <div className="card">
      <div className="card-heading">
        <PhaseBadge tone="blue">PLAN</PhaseBadge>
        <h3>Review the TDD plan</h3>
      </div>
      <Markdown source={plan.summary} />
      <ol className="plan-steps">
        {plan.steps.map((s) => (
          <li key={s.id}>
            <span className="plan-step-title">{s.title}</span>
            <span className="plan-step-rationale">{s.rationale}</span>
          </li>
        ))}
      </ol>
      <p className="muted">
        {snapshot.kind === 'refactor'
          ? 'Each step is one bite-size, behavior-preserving change — the whole suite is re-run after every step to prove nothing broke.'
          : 'Each step becomes one failing test you approve before any implementation is written.'}
      </p>
      {snapshot.uiShots.available && snapshot.uiShots.checked && (
        snapshot.uiShots.checked.ok ? (
          <p className="muted shots-note">
            📸 UI screenshots ready — dev server verified at {snapshot.uiShots.checked.url} and a
            test frame captured.
          </p>
        ) : (
          <div className="approve-blocked">
            ⚠ UI screenshots may not work: {snapshot.uiShots.checked.error}. You can fix this (e.g.
            start the server yourself) and captures will retry, or skip screenshots in session
            settings.
          </div>
        )
      )}
      <FeedbackActions
        busy={snapshot.busy}
        approveLabel={`Approve plan (${plan.steps.length} ${snapshot.kind === 'refactor' ? 'steps' : 'tests'})`}
        reviseLabel="Request changes"
        onApprove={() => send('approve-plan')}
        onRevise={(feedback) => send('reject-plan', { feedback })}
      />
    </div>
  )
}

function RedCard({ snapshot, cyc }: { snapshot: TddSnapshot; cyc: CycleRecord }): React.JSX.Element {
  const run = cyc.redRun
  const validRed = run ? !run.passed && !run.noTests : false
  const [tab, setTab] = useState<'test' | 'changes'>('test')

  return (
    <div className="card">
      <div className="card-heading">
        <PhaseBadge tone="red">RED</PhaseBadge>
        <h3>
          Step {snapshot.currentIndex + 1}/{snapshot.cycles.length}: {cyc.step.title}
        </h3>
      </div>
      {cyc.redNotes && <p className="muted">{cyc.redNotes}</p>}

      {run && (
        <TestProof
          title={
            validRed
              ? 'Proven: this test FAILS (as TDD requires)'
              : run.noTests
                ? 'Problem: the runner matched no tests'
                : 'Problem: this test already PASSES — invalid RED'
          }
          run={run}
          expect="fail"
        />
      )}

      <div className="tabs">
        <button className={tab === 'test' ? 'tab active' : 'tab'} onClick={() => setTab('test')}>
          {cyc.testFile ?? 'test file'}
        </button>
        {(cyc.testChanges?.length ?? 0) > 0 && (
          <button className={tab === 'changes' ? 'tab active' : 'tab'} onClick={() => setTab('changes')}>
            All changes ({cyc.testChanges!.length})
          </button>
        )}
      </div>
      {tab === 'test' ? (
        <MonacoView
          path={cyc.testFile ?? 'test.ts'}
          value={cyc.testCode ?? '(could not read test file)'}
          readOnly
          height="280px"
        />
      ) : (
        <DiffSet changes={cyc.testChanges ?? []} height="280px" />
      )}

      <FeedbackActions
        busy={snapshot.busy}
        approveLabel="Approve failing test → implement"
        reviseLabel="Request a different test"
        onApprove={() => send('approve-red')}
        onRevise={(feedback) => send('revise-red', { feedback })}
        approveDisabled={!validRed}
        approveDisabledReason={
          run?.noTests
            ? 'tdex could not run this test — ask for a revision.'
            : run?.passed
              ? 'A RED test must fail first. This one passed, so there is nothing to drive the implementation.'
              : undefined
        }
        extra={
          <>
            <button
              className="btn btn-ghost"
              disabled={snapshot.busy}
              title="Run the same test again without changing it — e.g. after installing a dependency in the terminal"
              onClick={() => send('rerun-red')}
            >
              Re-run proof
            </button>
            <button className="btn btn-ghost" disabled={snapshot.busy} onClick={() => send('skip-step')}>
              Skip step
            </button>
          </>
        }
      />
    </div>
  )
}

function GreenCard({ snapshot, cyc }: { snapshot: TddSnapshot; cyc: CycleRecord }): React.JSX.Element {
  const targetGreen = cyc.greenRun?.passed === true
  const suiteGreen = cyc.suiteRun
    ? cyc.suiteRun.passed || cyc.suiteRun.toleratedByBaseline === true
    : true
  const allGreen = targetGreen && suiteGreen

  return (
    <div className="card">
      <div className="card-heading">
        <PhaseBadge tone="green">GREEN</PhaseBadge>
        <h3>
          Step {snapshot.currentIndex + 1}/{snapshot.cycles.length}: review the implementation
        </h3>
      </div>
      {cyc.greenNotes && <p className="muted">{cyc.greenNotes}</p>}
      {(cyc.greenAttempts ?? 1) > 1 && (
        <p className="muted">Took {cyc.greenAttempts} attempts — failures were fed back to the harness.</p>
      )}

      {cyc.greenRun && (
        <TestProof
          title={targetGreen ? `Proven: "${cyc.testName}" now PASSES` : 'Target test is still failing'}
          run={cyc.greenRun}
          expect="pass"
        />
      )}
      {cyc.suiteRun && (
        <TestProof
          title={
            cyc.suiteRun.toleratedByBaseline
              ? 'Suite matches the pre-existing baseline (no new failures)'
              : suiteGreen
                ? 'Proven: full suite is green (no regressions)'
                : 'Regression: the full suite is failing'
          }
          run={cyc.suiteRun}
          expect="pass"
        />
      )}

      {cyc.greenShots && (
        <ShotCompare
          report={cyc.greenShots}
          onSkipSession={
            snapshot.uiShots.enabled ? () => send('set-ui-shots', { enabled: false }) : undefined
          }
        />
      )}

      <h4 className="section-label">What changed to make it pass</h4>
      <DiffSet changes={cyc.implementationChanges ?? []} height="300px" />

      <FeedbackActions
        busy={snapshot.busy}
        approveLabel="Approve implementation"
        reviseLabel="Request changes"
        onApprove={() => send('approve-green')}
        onRevise={(feedback) => send('revise-green', { feedback })}
        approveDisabled={!allGreen}
        approveDisabledReason="tdex has not proven a fully green run — send feedback or abort."
      />
    </div>
  )
}

function RefactorDecisionCard(): React.JSX.Element {
  const [notes, setNotes] = useState('')
  return (
    <div className="card">
      <div className="card-heading">
        <PhaseBadge tone="purple">REFACTOR</PhaseBadge>
        <h3>Tests are green. Refactor, or continue?</h3>
      </div>
      <p className="muted">
        This is the third step of the cycle: improve the design while the tests protect you. Or move
        straight on to the next failing test.
      </p>
      <textarea
        className="feedback-input"
        placeholder="Optional: what should the refactor focus on? (e.g. extract the sorting into a helper)"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
      />
      <div className="actions-row">
        <button
          className="btn btn-purple"
          onClick={() => send('refactor-decision', { decision: 'refactor', notes: notes.trim() || undefined })}
        >
          Refactor now
        </button>
        <button className="btn btn-primary" onClick={() => send('refactor-decision', { decision: 'continue' })}>
          Continue to next test →
        </button>
      </div>
    </div>
  )
}

function RefactorReviewCard({
  snapshot,
  cyc
}: {
  snapshot: TddSnapshot
  cyc: CycleRecord
}): React.JSX.Element {
  const green = cyc.refactorRun?.passed === true || cyc.refactorRun?.toleratedByBaseline === true
  return (
    <div className="card">
      <div className="card-heading">
        <PhaseBadge tone="purple">REFACTOR</PhaseBadge>
        <h3>
          {snapshot.kind === 'refactor'
            ? `Step ${snapshot.currentIndex + 1}/${snapshot.cycles.length}: ${cyc.step.title}`
            : 'Review the refactor'}
        </h3>
      </div>
      {cyc.refactorNotes && <p className="muted">{cyc.refactorNotes}</p>}
      {cyc.refactorRun && (
        <TestProof
          title={
            cyc.refactorRun.toleratedByBaseline
              ? 'Suite matches the pre-existing baseline (no new failures)'
              : green
                ? 'Proven: full suite still green after refactor'
                : 'Refactor broke the suite'
          }
          run={cyc.refactorRun}
          expect="pass"
        />
      )}
      {cyc.refactorShots && (
        <ShotCompare
          report={cyc.refactorShots}
          onSkipSession={
            snapshot.uiShots.enabled ? () => send('set-ui-shots', { enabled: false }) : undefined
          }
        />
      )}
      <DiffSet changes={cyc.refactorChanges ?? []} height="300px" />
      <FeedbackActions
        busy={false}
        approveLabel={
          snapshot.kind === 'refactor' ? 'Approve step → next step' : 'Approve refactor → next test'
        }
        reviseLabel="Request changes"
        onApprove={() => send('approve-refactor')}
        onRevise={(feedback) => send('revise-refactor', { feedback })}
        approveDisabled={!green}
        approveDisabledReason="The suite is not green — a refactor must never change behavior."
        extra={
          snapshot.kind === 'refactor' ? (
            <button
              className="btn btn-ghost"
              title="Undo this step's changes and move on — the codebase returns to the last proven-green state"
              onClick={() => send('skip-step')}
            >
              Skip &amp; undo this step
            </button>
          ) : undefined
        }
      />
    </div>
  )
}

function CompleteCard({ snapshot }: { snapshot: TddSnapshot }): React.JSX.Element {
  const done = snapshot.cycles.filter((c) => c.status === 'green' || c.status === 'refactored').length
  const skipped = snapshot.cycles.filter((c) => c.status === 'skipped').length
  return (
    <div className="card card-complete">
      <h3>{snapshot.kind === 'refactor' ? '🎉 Refactor complete' : '🎉 Feature complete'}</h3>
      <p>
        {snapshot.kind === 'refactor'
          ? `${done} of ${snapshot.cycles.length} bite-size steps applied${skipped > 0 ? ` (${skipped} skipped & undone)` : ''}. The full suite was proven green after every one.`
          : `${done} of ${snapshot.cycles.length} behaviors implemented test-first${skipped > 0 ? ` (${skipped} skipped)` : ''}. Every red and every green was proven by tdex and approved by you.`}
      </p>
      <button className="btn btn-primary" onClick={() => useStore.getState().clearSession()}>
        Start another feature
      </button>
    </div>
  )
}
