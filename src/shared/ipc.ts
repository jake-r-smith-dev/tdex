import type {
  FileOpResult,
  FilePayload,
  HarnessId,
  HarnessInfo,
  ProjectInfo,
  RunnerId,
  SessionKind,
  TddSnapshot,
  TreeNode
} from './types'

export const IPC = {
  openProjectDialog: 'dialog:open-project',
  openProjectPath: 'project:open-path',
  refreshHarnesses: 'harness:refresh',
  fileTree: 'project:file-tree',
  readFile: 'project:read-file',
  writeFile: 'project:write-file',
  createPath: 'project:create-path',
  renamePath: 'project:rename-path',
  deletePath: 'project:delete-path',
  pastePath: 'project:paste-path',
  revealPath: 'project:reveal-path',
  tddStart: 'tdd:start',
  tddCommand: 'tdd:command',
  tddSnapshot: 'tdd:snapshot',
  termCreate: 'term:create',
  termInput: 'term:input',
  termResize: 'term:resize',
  termDispose: 'term:dispose',
  termData: 'term:data',
  termExit: 'term:exit'
} as const

export type TddCommand =
  | 'set-model-config'
  | 'set-ui-shots'
  | 'set-parallel'
  | 'set-vibe'
  | 'accept-baseline'
  | 'retry-baseline'
  | 'approve-plan'
  | 'reject-plan'
  | 'approve-red'
  | 'revise-red'
  | 'rerun-red'
  | 'skip-step'
  | 'approve-green'
  | 'revise-green'
  | 'refactor-decision'
  | 'approve-refactor'
  | 'revise-refactor'
  | 'abort'

export interface TddCommandPayload {
  feedback?: string
  decision?: 'refactor' | 'continue'
  notes?: string
  /** For set-model-config: empty string = back to the CLI default. */
  model?: string
  effort?: string
  /** For set-ui-shots / set-parallel / set-vibe: turn the feature on/off for this session. */
  enabled?: boolean
}

export interface StartFeaturePayload {
  feature: string
  /** 'feature' (default) or 'refactor' — see SessionKind. */
  kind?: SessionKind
  harnessId: HarnessId
  runnerId: RunnerId
  /** Model override passed to the harness CLI; omitted = harness default. */
  model?: string
  /** Effort level passed to the harness CLI; omitted = harness default. */
  effort?: string
  /**
   * Capture before/after screenshots around UI-touching phases. The harness
   * discovers how to launch the project's dev server during planning; tdex
   * runs and manages the server process itself.
   */
  uiShots?: boolean
  /**
   * Parallel look-ahead mode (off by default): write and prove the next
   * step's failing test in the background while the user reviews the current
   * step, so review gates appear without waiting.
   */
  parallel?: boolean
  /**
   * Vibe mode (off by default): auto-approve every gate whose proof passed,
   * pausing only when tdex cannot prove the step or judgment is required.
   */
  vibe?: boolean
  /**
   * Skip ONLY the plan-review gate (off by default): the plan is auto-approved
   * and the first RED starts immediately; every later gate still waits.
   * Redundant when vibe is on.
   */
  skipPlanReview?: boolean
}

export interface TermCreated {
  id: number
  shell: string
}

/** The API exposed on `window.tdex` by the preload script. */
export interface TdexApi {
  /** process.platform of the host ('win32' | 'darwin' | 'linux' | ...). */
  platform: string
  openProjectDialog(): Promise<ProjectInfo | null>
  openProjectPath(dir: string): Promise<ProjectInfo | null>
  refreshHarnesses(): Promise<HarnessInfo[]>
  getFileTree(): Promise<TreeNode[]>
  readFile(path: string): Promise<FilePayload | null>
  writeFile(path: string, content: string): Promise<boolean>
  createPath(relPath: string, kind: 'file' | 'dir'): Promise<FileOpResult>
  renamePath(from: string, to: string): Promise<FileOpResult>
  /** Moves the entry to the OS trash / recycle bin. */
  deletePath(relPath: string): Promise<FileOpResult>
  /** Copies (or moves, when `move`) `source` into `targetDir`, auto-renaming on conflict. */
  pastePath(source: string, targetDir: string, move: boolean): Promise<FileOpResult>
  /** Shows the entry in the OS file manager. */
  revealPath(relPath: string): Promise<void>
  startFeature(payload: StartFeaturePayload): Promise<void>
  tddCommand(cmd: TddCommand, payload?: TddCommandPayload): Promise<void>
  onSnapshot(cb: (snap: TddSnapshot) => void): () => void
  termCreate(cols: number, rows: number): Promise<TermCreated>
  termInput(id: number, data: string): void
  termResize(id: number, cols: number, rows: number): void
  termDispose(id: number): void
  onTermData(cb: (id: number, data: string) => void): () => void
  onTermExit(cb: (id: number, exitCode: number) => void): () => void
}
