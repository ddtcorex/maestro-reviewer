import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const pkg = JSON.parse(readFileSync('package.json', 'utf-8')) as {
  version: string
  scripts: Record<string, string>
  peerDependencies: Record<string, string>
  devDependencies: Record<string, string>
  engines: Record<string, string>
}

describe('stack pins', () => {
  it('the cordis peer admits the line the profile resolves', () => {
    expect(pkg.peerDependencies['@deepseek-ai/cordis']).toBe('~4.2.0 || ~4.3.0')
    expect(pkg.devDependencies['@deepseek-ai/cordis']).toBe('4.3.0')
  })

  it('the profile runs the DSH 0.4 line, with one version for every direct DSH pin', () => {
    const profile = JSON.parse(readFileSync('profiles/reviewer-ci/package.json', 'utf-8')) as {
      dependencies: Record<string, string>
    }
    expect(profile.dependencies['@deepseek-ai/dsh']).toMatch(/^0\.4\./)
    expect(profile.dependencies['@deepseek-ai/dsh-agent-preset-registry']).toBe(profile.dependencies['@deepseek-ai/dsh'])
  })

  it('engines and every CI workflow run the Node line DSH requires', () => {
    expect(pkg.engines.node).toBe('^24.22.3 || >=26.13.1')
    for (const wf of ['ci.yml', 'release.yml', 'release-pin-and-image.yml']) {
      const text = readFileSync(`.github/workflows/${wf}`, 'utf-8')
      expect(text, wf).toMatch(/node-version: "24"/)
      expect(text, wf).not.toMatch(/node-version: "22"/)
    }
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
