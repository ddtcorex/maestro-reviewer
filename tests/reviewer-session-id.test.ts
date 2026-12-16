import { afterEach, describe, expect, it, vi } from 'vitest'
import { createEngineAgents } from '../src/host/engine.js'

afterEach(() => vi.restoreAllMocks())

describe('reviewer agent session ids', () => {
  it('differ between fan-out parts started in the same millisecond', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_797_408_637_433)
    const ids: string[] = []
    const ctx = { agents: { create: vi.fn(async (o: { sessionId: string }) => { ids.push(String(o.sessionId)); throw new Error('stop after create') }) } }
    const agents = createEngineAgents(ctx as any)
    const run = { forge: { mrBaseSha: async () => 'b1' }, model: { provider: 'p', model: 'm' } } as any
    const payload = { mrIid: 21, scope: { kind: 'mr' } } as any
    await Promise.allSettled([
      agents.reviewer(undefined, payload, run, undefined, undefined, { label: 'high-1', files: ['a.php'] } as any),
      agents.reviewer(undefined, payload, run, undefined, undefined, { label: 'high-3', files: ['b.php'] } as any),
    ])
    expect(ids.length).toBeGreaterThanOrEqual(2)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
