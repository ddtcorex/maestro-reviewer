import type { AgentUsage, Stage } from './telemetry.js'
import type { ReviewFinding } from './review-findings-tool.js'
export interface MrOpenedPayload {
  projectPath: string
  projectId: number
  mrIid: number
  sourceBranch: string
}

export type ReviewMode = 'quick' | 'deep'

export type ReviewScope =
  | { kind: 'mr' }
  | { kind: 'discussion'; discussionId: string; path: string; line: number }

import type { ReviewSkillProfile } from './skills-tool.js'

export interface ReviewRequest extends MrOpenedPayload {
  /** Why the review was requested: a CI-triggered review is `mention`; `push` marks a re-review after new commits. */
  trigger: 'mention' | 'push'
  mode: ReviewMode
  scope: ReviewScope
  /**
   * Set by the CI trigger from REVIEW_PROFILE. Undefined means the diff-only
   * generic review.
   */
  reviewProfile?: ReviewSkillProfile
  /**
   * MR head SHA from fetchMrDetail (ci-trigger sets it), stamped into the
   * comment marker so later CI runs can skip this review.
   */
  headSha?: string
  /**
   * Head SHA of the newest completed review, read from GitLab by ci-trigger.
   * The orchestrator's incremental block prefers it over the runner-local
   * history store.
   */
  priorHeadSha?: string
  /** MR base SHA the prior review recorded; with priorHeadSha it allows an interdiff review. */
  priorBaseSha?: string
  /** A `/maestro rereview <path>`: review only files under this repository-relative prefix. */
  pathPrefix?: string
  /** A `/maestro rereview` of the whole MR: never narrowed to what changed since the prior review. */
  wholeMr?: boolean
  /** The prior review did not see every file. */
  priorPartial?: boolean
}

export interface ReviewResult {
  /** false = the review could not run or failed outright (infra error) — a CI caller should exit non-zero. */
  ok: boolean
  summary?: string
  failures: string[]
  durationMs: number
  /** Tool calls the review's agents attempted, per tool name (absent when no agent ran). */
  toolCalls?: Record<string, number>
  /** Wall clock per stage in ms (boot is added by the CI trigger). */
  stages?: Partial<Record<Stage, number>>
  /** The reviewer's findings (merged across fan-out parts), for the Code Quality report and the gate. */
  findings?: ReviewFinding[]
  /** Some files were not reviewed (a failed fan-out part): the gate fails closed on it. */
  partial?: boolean
  /** Token usage per agent run; `usage` is null when the session reported none. */
  usage?: AgentUsage[]
}
