import { describe, it, expect } from 'vitest'

describe('withAuditorDegrade', () => {
  it('withAuditorDegrade returns reviewer-only note when the auditor throws', async () => {
    const { withAuditorDegrade } = await import('../src/host/orchestrator.js')
    const wrapped = withAuditorDegrade(async () => { throw new Error('govard: binary not found') })
    await expect(wrapped('/tmp/x', {} as any)).resolves.toMatch(/reviewer-only/)
  })

  it('withAuditorDegrade passes auditor output through', async () => {
    const { withAuditorDegrade } = await import('../src/host/orchestrator.js')
    const wrapped = withAuditorDegrade(async () => 'audit says hi')
    await expect(wrapped('/tmp/x', {} as any)).resolves.toBe('audit says hi')
  })
})
