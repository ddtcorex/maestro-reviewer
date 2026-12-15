import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const pkg = JSON.parse(readFileSync('package.json', 'utf-8')) as {
  version: string
  scripts: Record<string, string>
  peerDependencies: Record<string, string>
  devDependencies: Record<string, string>
}

describe('stack pins', () => {
  it('the cordis peer admits the line the profile resolves', () => {
    expect(pkg.peerDependencies['@deepseek-ai/cordis']).toBe('~4.1.0 || ~4.2.0')
    expect(pkg.devDependencies['@deepseek-ai/cordis']).toBe('4.2.0')
  })

  it('docker:build tags the package version', () => {
    expect(pkg.scripts['docker:build']).toContain(`maestro-reviewer:${pkg.version}`)
  })

  it('every @deepseek-ai/dsh-* devDependency is the version the reviewer-ci profile pins for @deepseek-ai/dsh', () => {
    const profile = JSON.parse(readFileSync('profiles/reviewer-ci/package.json', 'utf-8')) as {
      dependencies: Record<string, string>
    }
    const versions = [...new Set(
      Object.entries(pkg.devDependencies)
        .filter(([name]) => /^@deepseek-ai\/dsh-/.test(name))
        .map(([, version]) => version),
    )]
    expect(versions).toHaveLength(1)
    expect(versions[0]).toBe(profile.dependencies['@deepseek-ai/dsh'])
  })
})
