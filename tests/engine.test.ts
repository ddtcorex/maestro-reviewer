import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/host/ci-clone.js', () => ({
  cloneSourceRepo: vi.fn(async (opts: any) => opts.dir),
  defaultRun: vi.fn(async () => {}),
  redactCloneUrl: (u: string) => u,
}))
vi.mock('../src/host/review-history.js', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../src/host/review-history.js')>()
  return {
    ...mod,
    recordReviewStart: vi.fn(async () => {}),
    recordReviewFinish: vi.fn(async () => {}),
    lastCompletedReview: vi.fn(async () => undefined),
  }
})

const payload = (o: Record<string, unknown> = {}) => ({
  projectPath: 'group/proj', projectId: 1, mrIid: 2, sourceBranch: 'feat/x', headSha: 'abc123',
  trigger: 'mention', mode: 'quick', scope: { kind: 'mr' }, ...o,
}) as any

const gitlab = { baseUrl: 'https://gitlab.example.com', token: 't', botUsername: 'bot' }
const model = { provider: 'p', model: 'm' } as any

function fakeAgents() {
  const reviewerPaths: Array<string | undefined> = []
  return {
    reviewerPaths,
    agents: {
      reviewer: vi.fn(async (worktreePath: string | undefined) => { reviewerPaths.push(worktreePath); return { summary: '1 new inline comment(s).', failures: [] } }),
      auditor: vi.fn(async () => '## Maestro Performance Audit\n\nok'),
    },
  }
}

let notePosts: string[]
beforeEach(async () => {
  notePosts = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    if ((init.method ?? 'GET') === 'POST' && /\/notes$/.test(url)) notePosts.push(url)
    return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
  }))
  const history = await import('../src/host/review-history.js')
  vi.mocked(history.recordReviewStart).mockClear()
  vi.mocked(history.recordReviewFinish).mockClear()
})
afterEach(() => { vi.unstubAllGlobals(); delete process.env.GITLAB_HOST })

async function engineWith(agents: any) {
  const { createReviewEngine } = await import('../src/host/engine.js')
  return createReviewEngine({} as any, agents)
}

describe('review engine', () => {
  it('diff: reviews without a worktree and posts exactly one comment', async () => {
    const { agents, reviewerPaths } = fakeAgents()
    const engine = await engineWith(agents)
    const r = await engine.run(payload(), { gitlab, access: { kind: 'diff' }, model, agentTimeoutMs: 1000 })
    expect(r.ok).toBe(true)
    expect(reviewerPaths).toEqual([undefined])
    expect(notePosts).toHaveLength(1)
  })

  it('clone: clones from the given host and never reads GITLAB_HOST', async () => {
    process.env.GITLAB_HOST = 'env.example.com'
    const { cloneSourceRepo } = await import('../src/host/ci-clone.js')
    vi.mocked(cloneSourceRepo).mockClear()
    const { agents } = fakeAgents()
    const engine = await engineWith(agents)
    await engine.run(payload({ mode: 'deep' }), { gitlab, access: { kind: 'clone', host: 'clone.example.com' }, model, agentTimeoutMs: 1000 })
    expect(cloneSourceRepo).toHaveBeenCalledWith(expect.objectContaining({ host: 'clone.example.com', headSha: 'abc123', token: 't' }))
  })

  it('records one history start and one finish per run, and notifies once with the final status', async () => {
    const history = await import('../src/host/review-history.js')
    const notify = vi.fn()
    const failing = { reviewer: vi.fn(async () => { throw new Error('boom') }), auditor: vi.fn() }
    const engine = await engineWith(failing)
    const r = await engine.run(payload(), { gitlab, access: { kind: 'diff' }, model, agentTimeoutMs: 1000, notify })
    expect(r.ok).toBe(false)
    expect(history.recordReviewStart).toHaveBeenCalledTimes(1)
    expect(history.recordReviewFinish).toHaveBeenCalledTimes(1)
    expect(notify).toHaveBeenCalledTimes(1)
    expect(notify).toHaveBeenCalledWith('failed', 'boom', expect.any(Number))
  })

  it('returns the tool calls the agents made, counted per tool, on success and on failure', async () => {
    const counting = {
      reviewer: vi.fn(async (_w: unknown, _p: unknown, run: any) => {
        for (const t of ['grep', 'read', 'grep', 'report_review_findings']) run.onToolCall(t)
        return { summary: 'ok', failures: [] }
      }),
      auditor: vi.fn(),
    }
    const ok = await (await engineWith(counting)).run(payload(), { gitlab, access: { kind: 'diff' }, model, agentTimeoutMs: 1000 })
    expect(ok.toolCalls).toEqual({ grep: 2, read: 1, report_review_findings: 1 })
    const failing = { reviewer: vi.fn(async (_w: unknown, _p: unknown, run: any) => { run.onToolCall('read'); throw new Error('boom') }), auditor: vi.fn() }
    const bad = await (await engineWith(failing)).run(payload(), { gitlab, access: { kind: 'diff' }, model, agentTimeoutMs: 1000 })
    expect(bad.ok).toBe(false)
    expect(bad.toolCalls).toEqual({ read: 1 })
  })

  it('passes the explicit model to the agent runners', async () => {
    const { agents } = fakeAgents()
    const engine = await engineWith(agents)
    await engine.run(payload(), { gitlab, access: { kind: 'diff' }, model, agentTimeoutMs: 1234 })
    const call = agents.reviewer.mock.calls[0] as unknown[]
    expect(call[0]).toBeUndefined()
    expect(call[2]).toMatchObject({ model, agentTimeoutMs: 1234, gitlab })
  })
})

describe('notify duration', () => {
  it('reports the review duration measured from the signals start, after the history and compare calls', async () => {
    const history = await import('../src/host/review-history.js')
    vi.mocked(history.recordReviewStart).mockImplementationOnce(async () => { await new Promise(r => setTimeout(r, 120)) })
    const notify = vi.fn()
    const { agents } = fakeAgents()
    const engine = await engineWith(agents)
    await engine.run(payload(), { gitlab, access: { kind: 'diff' }, model, agentTimeoutMs: 1000, notify })
    const [status, , durationMs] = notify.mock.calls[0] as [string, string, number]
    expect(status).toBe('completed')
    expect(typeof durationMs).toBe('number')
    expect(durationMs).toBeLessThan(100)
  })
})

describe('failed report location', () => {
  const failingForge = {
    mrHeadSha: async () => 'abc', mrBaseSha: async () => 'b', compare: async () => undefined,
    reviewScope: async () => ({ files: [{ path: 'a', bytes: 1 }], skipped: [] }),
    postNote: async () => { throw new Error('GitLab API error 500') },
    replyToDiscussion: async () => {}, postFindings: async () => {},
    signals: () => ({ start: async () => {}, finish: async () => {} }), mountAgentTools: async () => {},
  }

  it('writes the failed report into REVIEW_REPORT_DIR', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'failed-report-'))
    process.env.REVIEW_REPORT_DIR = dir
    process.env.SOURCE_PROJECT_ID = '1'
    try {
      const { agents } = fakeAgents()
      const engine = await engineWith(agents)
      await engine.run(payload(), { gitlab, access: { kind: 'diff' }, model, agentTimeoutMs: 1000, forge: failingForge as any })
      const files = await readdir(dir)
      expect(files).toHaveLength(1)
      expect(files[0]).toMatch(/^2-\d+\.md$/)
    } finally {
      delete process.env.REVIEW_REPORT_DIR
      delete process.env.SOURCE_PROJECT_ID
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('logs and skips the failed report when REVIEW_REPORT_DIR is unset', async () => {
    delete process.env.REVIEW_REPORT_DIR
    process.env.SOURCE_PROJECT_ID = '1'
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const { agents } = fakeAgents()
      const engine = await engineWith(agents)
      await engine.run(payload(), { gitlab, access: { kind: 'diff' }, model, agentTimeoutMs: 1000, forge: failingForge as any })
      expect(warn).toHaveBeenCalledWith(expect.stringMatching(/REVIEW_REPORT_DIR/))
    } finally {
      warn.mockRestore()
      delete process.env.SOURCE_PROJECT_ID
    }
  })
})
