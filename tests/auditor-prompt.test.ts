import { describe, it, expect } from 'vitest'
import { buildAuditorPrompt } from '../src/host/orchestrator.js'

describe('buildAuditorPrompt', () => {
  it('asks for a static review and drops the environment section', () => {
    const prompt = buildAuditorPrompt()
    expect(prompt).not.toMatch(/bring up the environment/)
    expect(prompt).not.toContain('govard env up')
    expect(prompt).toMatch(/do not run the test suite/)
    expect(prompt).toMatch(/static/i)
    expect(prompt).toMatch(/omit.*environment.*test suite/i)
  })
})
