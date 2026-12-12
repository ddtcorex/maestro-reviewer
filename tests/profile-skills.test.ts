import { describe, it, expect } from 'vitest'
import { REVIEW_PROFILE_SKILLS, MAESTRO_SKILLS_INSTALL_COMMAND, loadedReviewProfile } from '../src/host/skills-tool.js'

describe('loadedReviewProfile', () => {
  // Takes the plain Agent object (`handle.agent` / the tool's `exec.agent`), never `ctx.agent`:
  // Cordis's Context proxy throws on a property nobody injected, and `agent` is not an injectable service here.
  it('returns undefined for a fresh agent with no profile loaded yet', () => {
    expect(loadedReviewProfile({})).toBeUndefined()
  })

  it('returns undefined when there is no agent at all', () => {
    expect(loadedReviewProfile(undefined)).toBeUndefined()
  })
})

describe('magento2 review skill profile', () => {
  it('loads the frontend/hyva skills alongside the backend passes', () => {
    const profile = REVIEW_PROFILE_SKILLS.magento2
    expect(profile).toContain('magento2-frontend-dev')
    expect(profile).toContain('magento2-hyva-dev')
    // Dependency order: dev-core must come before the skills that depend on it.
    expect(profile.indexOf('magento2-dev-core')).toBeLessThan(profile.indexOf('magento2-frontend-dev'))
    expect(profile.indexOf('magento2-dev-core')).toBeLessThan(profile.indexOf('magento2-hyva-dev'))
  })

  it('installer command provisions the same frontend skills', () => {
    expect(MAESTRO_SKILLS_INSTALL_COMMAND).toContain('magento2-frontend-dev')
    expect(MAESTRO_SKILLS_INSTALL_COMMAND).toContain('magento2-hyva-dev')
  })
})
