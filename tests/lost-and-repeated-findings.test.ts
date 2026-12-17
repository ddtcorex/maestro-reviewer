import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply, type ReviewFinding } from '../src/host/review-findings-tool.js'
import { postReviewFindings } from '../src/host/forge/gitlab/mr-api.js'
import { findingCodeMarker } from '../src/host/review-feedback.js'

afterEach(() => { vi.unstubAllGlobals() })

const BOT = 'maestro-bot'

function reportTool(onReport: (f: ReviewFinding[]) => void) {
  const tools: any[] = []
  apply({ tools: { register: (t: any) => tools.push(t) } } as any, { onReport })
  return tools.find((t) => t.name === 'report_review_findings')
}

describe('a new finding without a location', () => {
  it('is sent back once for its path and line, then recorded as is', async () => {
    const reports: ReviewFinding[][] = []
    const tool = reportTool((f) => reports.push(f))
    const unlocated = { status: 'new', body: 'Depth check fails open.', severity: 'major', code: 'SEC-DEPTH' }
    await expect(tool.execute({ findings: [unlocated] })).rejects.toThrow(/finding 1 has no path or line/)
    expect(reports).toHaveLength(1)
    await expect(tool.execute({ findings: [unlocated] })).resolves.toEqual({ received: 1 })
  })

  it('is posted as a top-level note instead of failing', async () => {
    const bodies: string[] = []
    const paths: string[] = []
    const fetcher = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      paths.push(new URL(String(url)).pathname)
      if (init?.method === 'POST') bodies.push(JSON.parse(String(init.body)).body)
      return new Response('{}', { status: 201 })
    }) as unknown as typeof fetch
    const finding: ReviewFinding = { status: 'new', body: 'Depth check fails open.', severity: 'major', code: 'SEC-DEPTH' }
    await postReviewFindings([finding], { baseUrl: 'https://g', token: 't', projectId: 1, mrIid: 5, fetcher })
    expect(paths).toEqual(['/api/v4/projects/1/merge_requests/5/discussions'])
    expect(bodies[0]).toContain('No file location')
    expect(bodies[0]).toContain('Depth check fails open.')
    expect(bodies[0]).toContain(findingCodeMarker('SEC-DEPTH'))
  })

  it('names itself without "undefined" when posting fails', async () => {
    const { postFindingsSequentially } = await import('../src/host/engine.js')
    const forge = { postFindings: async () => { throw new Error('GitLab API error 500') } }
    const r = await postFindingsSequentially(forge, [{ status: 'new', body: 'x', severity: 'minor', code: 'BUG-X' }])
    expect(r.failures).toEqual(['BUG-X (no location): GitLab API error 500'])
  })
})

describe('engine findings and resolved threads', () => {
  it('counts a resolved engine thread as already raised, so it is not reposted', async () => {
    const resolved = { author: { username: BOT }, body: `🟡 Major · x\n\n${findingCodeMarker('SEC-SECRET-IN-DIFF')}`, system: false, resolved: true, position: { new_path: 'src/Test/A.php' } }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const page = Number(/[?&]page=(\d+)/.exec(url)?.[1] ?? 1)
      return new Response(JSON.stringify(page === 1 ? [{ notes: [resolved] }] : []), { status: 200 })
    }))
    const { gitlabForge } = await import('../src/host/forge/gitlab/index.js')
    const forge = gitlabForge({ baseUrl: 'https://g', token: 't', botUsername: BOT }, { projectId: 5, mrIid: 9 })
    expect(await forge.openFindingKeys!()).toEqual(new Set(['SEC-SECRET-IN-DIFF@src/Test/A.php']))
  })
})

describe('summary counts', () => {
  it('includes the engine findings posted before the reviewer', async () => {
    const { postWithFilters } = await import('../src/host/engine.js')
    const forge = { postFindings: async () => {} }
    const engine: ReviewFinding[] = [{ status: 'new', path: 'a.php', line: 1, body: 's', severity: 'major', code: 'SEC-SECRET-IN-DIFF' }]
    const out = await postWithFilters(forge as any, [{ status: 'new', path: 'b.php', line: 2, body: 'm', severity: 'minor', code: 'BUG-M' }], {
      worktreePath: undefined, diffTruncated: false, enginePosted: engine,
    })
    expect(out.summary).toMatch(/^2 new inline comment\(s\)/)
    expect(out.severityCounts).toEqual({ major: 1, minor: 1 })
  })
})
