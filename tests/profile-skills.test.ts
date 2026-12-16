import { describe, it, expect } from 'vitest'
import { apply, REVIEW_PROFILES, REVIEW_PROFILE_SKILLS, MAESTRO_SKILLS_INSTALL_COMMAND, loadedReviewProfile } from '../src/host/skills-tool.js'

const EXPECTED_PROFILES: Record<string, readonly string[]> = {
  magento2: ['govard-toolbox', 'govard-magento', 'magento2-dev-core', 'magento2-frontend-dev', 'magento2-hyva-dev', 'magento2-code-review', 'magento2-linter', 'magento2-security-scan', 'magento2-performance-audit', 'lean-review'],
  laravel: ['govard-toolbox', 'govard-laravel', 'php-dev-core', 'lean-review'],
  symfony: ['govard-toolbox', 'govard-symfony', 'php-dev-core', 'lean-review'],
  wordpress: ['govard-toolbox', 'govard-wordpress', 'php-dev-core', 'lean-review'],
  generic: ['lean-review'],
  typescript: ['ts-dev-core', 'lean-review'],
  go: ['go-dev-core', 'lean-review'],
  rust: ['rust-dev-core', 'lean-review'],
}

function loadProfileTool(available: readonly string[]) {
  let tool: { execute: (args: unknown, exec: unknown) => Promise<{ profile: string; skills: Array<{ name: string; content: string }> }> } | undefined
  apply({
    tools: { register: (t: typeof tool) => { tool = t } },
    skills: {
      list: async () => available.map(name => ({ name, description: `${name} skill` })),
      get: async (name: string) => (available.includes(name) ? { name, description: `${name} skill`, content: `body of ${name}` } : undefined),
    },
  } as never)
  if (tool === undefined) throw new Error('skills tool was not registered')
  return tool
}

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

  it('installer command provisions the dev-core and lean-review skills', () => {
    for (const skill of ['ts-dev-core', 'go-dev-core', 'rust-dev-core', 'lean-review']) {
      expect(MAESTRO_SKILLS_INSTALL_COMMAND).toContain(skill)
    }
  })
})

describe('review profiles', () => {
  it('each profile loads exactly its skill list', async () => {
    expect(REVIEW_PROFILES).toEqual(Object.keys(EXPECTED_PROFILES))
    expect(REVIEW_PROFILE_SKILLS).toEqual(EXPECTED_PROFILES)
    const available = [...new Set(Object.values(EXPECTED_PROFILES).flat())]
    for (const [profile, names] of Object.entries(EXPECTED_PROFILES)) {
      const tool = loadProfileTool(available)
      const out = await tool.execute({ profile }, { agent: {} })
      expect(out.skills.map(s => s.name), profile).toEqual(names)
    }
  })

  it('typescript fails closed naming ts-dev-core when it is missing', async () => {
    const tool = loadProfileTool(['lean-review'])
    await expect(tool.execute({ profile: 'typescript' }, { agent: {} }))
      .rejects.toThrow(/Missing required review skill\(s\) for profile "typescript": ts-dev-core/)
  })
})
