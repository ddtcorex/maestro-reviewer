import { describe, expect, it, vi } from 'vitest'
import { postReviewFindings } from '../src/host/forge/gitlab/mr-api.js'
import type { ReviewFinding } from '../src/host/review-findings-tool.js'

const finding: ReviewFinding = { status: 'reply', discussionId: 'bad-id', code: 'BUG-X', body: 'Still open.', reviewedHead: 'abc1234' }
const config = (fetcher: typeof fetch) => ({ baseUrl: 'https://g', token: 't', projectId: 1, mrIid: 5, fetcher })

describe('postReviewFindings reply fallback', () => {
  it('posts a top-level note when the reply target is gone', async () => {
    const paths: string[] = []
    const bodies: string[] = []
    const fetcher = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const path = new URL(String(url)).pathname
      paths.push(path)
      if (init?.method === 'POST') bodies.push(JSON.parse(String(init.body)).body)
      if (path.includes('/discussions/bad-id/notes')) return new Response('{"message":"404 Discussion Not Found"}', { status: 404 })
      return new Response('{}', { status: 200 })
    }) as unknown as typeof fetch

    await postReviewFindings([finding], config(fetcher))

    expect(paths).toEqual([
      '/api/v4/projects/1/merge_requests/5/discussions/bad-id/notes',
      '/api/v4/projects/1/merge_requests/5/discussions',
    ])
    expect(bodies[1]).toContain('Reply target not found')
    expect(bodies[1]).toContain('Still open.')
    expect(bodies[1]).toContain('<!-- maestro-finding code=BUG-X -->')
    expect(bodies[1]).toContain('<!-- maestro-head sha=abc1234 -->')
  })

  it('does not fall back on a server error', async () => {
    const paths: string[] = []
    const fetcher = vi.fn(async (url: string | URL | Request) => {
      const path = new URL(String(url)).pathname
      paths.push(path)
      if (path.includes('/discussions/bad-id/notes')) return new Response('boom', { status: 500 })
      return new Response('{}', { status: 200 })
    }) as unknown as typeof fetch

    await expect(postReviewFindings([finding], config(fetcher))).rejects.toThrow('GitLab API error 500')
    expect(paths).toEqual(['/api/v4/projects/1/merge_requests/5/discussions/bad-id/notes'])
  })
})
