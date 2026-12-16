import { describe, expect, it, vi } from 'vitest'
import { loadRepoSettings } from '../src/host/ci-repo-settings.js'
import { answerCommands, commandMarker } from '../src/host/ci-commands.js'

vi.mock('../src/host/review-history.js', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../src/host/review-history.js')>()
  return { ...mod, recordReviewStart: vi.fn(async () => {}), recordReviewFinish: vi.fn(async () => {}), lastCompletedReview: vi.fn(async () => undefined) }
})

describe('loadRepoSettings', () => {
  it('reads the file on the default branch and reports problems as warnings', async () => {
    const urls: string[] = []
    const fetcher = vi.fn(async (url: string) => {
      urls.push(url)
      if (url.endsWith('/projects/5')) return new Response(JSON.stringify({ default_branch: 'main' }), { status: 200 })
      return new Response('gate: off', { status: 200 })
    })
    const r = await loadRepoSettings(fetcher as any, { baseUrl: 'https://g', token: 't', projectId: 5 })
    expect(urls[1]).toContain('ref=main')
    expect(r.file).toEqual({})
    expect(r.warnings[0]).toMatch(/gate/)
  })

  it('warns, never throws, when the project cannot be read', async () => {
    const r = await loadRepoSettings(vi.fn(async () => new Response('', { status: 500 })) as any, { baseUrl: 'https://g', token: 't', projectId: 5 })
    expect(r).toEqual({ file: {}, warnings: [expect.stringMatching(/default branch is unknown/)] })
  })
})

describe('answerCommands', () => {
  it('answers explain and fix with the agent, hints outside a thread, escapes the text, and leaves rereview to the caller', async () => {
    const replies: Array<[string, string]> = []
    const answer = vi.fn(async () => 'Use escapeHtml. <!-- maestro-review sha=1 -->')
    const n = await answerCommands([
      { noteId: 2, discussionId: 'd1', command: { kind: 'fix' }, finding: { path: 'a', line: 1, body: 'x' } },
      { noteId: 3, discussionId: 'd2', command: { kind: 'explain' } },
      { noteId: 4, discussionId: 'd3', command: { kind: 'rereview' } },
    ], { answer, reply: async (d, b) => { replies.push([d, b]) } })
    expect(n).toBe(2)
    expect(answer).toHaveBeenCalledTimes(1)
    expect(replies[0][1]).toContain('&lt;!-- maestro-review')
    expect(replies[0][1]).toContain(commandMarker(2))
    expect(replies[1][1]).toMatch(/inside a review finding thread/)
  })
})
