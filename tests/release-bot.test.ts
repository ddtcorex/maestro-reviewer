import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  dependenciesMatch,
  findExistingPinPr,
  imageTagFor,
  lockDiffOnlyReviewer,
  pinReviewerLock,
  lockfileDiffAllowed,
  pinBranchFor,
  readLockedReviewerVersion,
  waitForRegistry,
} from '../scripts/release-bot.mjs'

describe('lockfileDiffAllowed', () => {
  it('allows the pin-only diff', () => {
    expect(lockfileDiffAllowed([
      'profiles/reviewer-ci/package.json',
      'profiles/reviewer-ci/pnpm-lock.yaml',
    ])).toBe(true)
  })
  it('rejects unrelated churn', () => {
    expect(lockfileDiffAllowed([
      'profiles/reviewer-ci/pnpm-lock.yaml',
      'package.json',
    ])).toBe(false)
  })
  it('rejects an empty diff (nothing pinned: fail closed)', () => {
    expect(lockfileDiffAllowed([])).toBe(false)
  })
})

describe('imageTagFor', () => {
  it('tags per-version explicitly', () => { expect(imageTagFor('0.19.5')).toBe('ddtcorex/maestro-reviewer:0.19.5') })
})

describe('pinBranchFor', () => {
  it('names the bot branch Task 1 defined', () => {
    expect(pinBranchFor('0.19.5')).toBe('chore/pin-reviewer-ci-0.19.5')
  })
})

describe('waitForRegistry', () => {
  it('resolves once the poll observes the version', async () => {
    let calls = 0
    const poll = async () => {
      calls += 1
      return calls >= 3 ? '0.19.5' : '0.19.4'
    }
    await waitForRegistry('0.19.5', { timeoutMs: 60_000, poll, sleep: async () => {} })
    expect(calls).toBe(3)
  })
  it('rejects on timeout with zero side effects', async () => {
    let calls = 0
    const poll = async () => {
      calls += 1
      return '0.19.4'
    }
    await expect(waitForRegistry('0.19.5', { timeoutMs: 50, poll })).rejects.toThrow('0.19.5')
    // Zero side effects: the helper only polled, it created nothing.
    expect(calls).toBeGreaterThan(0)
  })
})

describe('findExistingPinPr', () => {
  const branch = 'chore/pin-reviewer-ci-0.19.5'
  it('returns the iid when an open pin PR exists (caller updates instead of creating)', async () => {
    const runGh = async () => JSON.stringify([{ number: 123, headRefName: branch }])
    await expect(findExistingPinPr('0.19.5', { runGh })).resolves.toBe(123)
  })
  it('ignores PRs on other branches', async () => {
    const runGh = async () => JSON.stringify([{ number: 124, headRefName: 'chore/release-0.19.5' }])
    await expect(findExistingPinPr('0.19.5', { runGh })).resolves.toBeUndefined()
  })
  it('returns undefined when no open pin PR exists (caller creates)', async () => {
    const runGh = async () => '[]'
    await expect(findExistingPinPr('0.19.5', { runGh })).resolves.toBeUndefined()
  })
})

describe('readLockedReviewerVersion', () => {
  const writeProfile = (lock: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'reviewer-ci-'))
    writeFileSync(join(dir, 'pnpm-lock.yaml'), lock)
    return dir
  }
  const lockWith = (versionLine: string) =>
    `importers:\n\n  .:\n    dependencies:\n      '@ddtcorex/maestro-reviewer':\n        specifier: 0.19.5\n        ${versionLine}\n`
  it('reads the locked reviewer version (peer-suffixed)', () => {
    const dir = writeProfile(lockWith('version: 0.19.5(@deepseek-ai/cordis@4.0.4)'))
    expect(readLockedReviewerVersion(dir)).toBe('0.19.5')
  })
  it('reads a bare locked reviewer version', () => {
    const dir = writeProfile(lockWith('version: 0.19.5'))
    expect(readLockedReviewerVersion(dir)).toBe('0.19.5')
  })
  it('returns undefined when the lockfile has no reviewer entry', () => {
    const dir = writeProfile('importers:\n\n  .:\n    dependencies:\n')
    expect(readLockedReviewerVersion(dir)).toBeUndefined()
  })
  it('returns undefined when the lockfile is unreadable', () => {
    expect(readLockedReviewerVersion(join(tmpdir(), 'reviewer-ci-missing-dir'))).toBeUndefined()
  })
})

const LOCK = readFileSync(new URL('../profiles/reviewer-ci/pnpm-lock.yaml', import.meta.url), 'utf8')
const FROM = /'@ddtcorex\/maestro-reviewer@(\d+\.\d+\.\d+)':/.exec(LOCK)![1]
const INTEGRITY = 'sha512-' + 'A'.repeat(86) + '=='

describe('pinReviewerLock', () => {
  it('moves only the reviewer lines to the new version and integrity', () => {
    const after = pinReviewerLock(LOCK, { from: FROM, to: '9.8.7', integrity: INTEGRITY })
    const a = LOCK.split('\n')
    const b = after.split('\n')
    expect(b.length).toBe(a.length)
    const changed = b.filter((line, i) => line !== a[i])
    expect(changed).toEqual([
      '        specifier: 9.8.7',
      expect.stringMatching(/^ {8}version: 9\.8\.7\(/),
      "  '@ddtcorex/maestro-reviewer@9.8.7':",
      `    resolution: {integrity: ${INTEGRITY}}`,
      expect.stringMatching(/^ {2}'@ddtcorex\/maestro-reviewer@9\.8\.7\(.*\)':$/),
    ])
    const dir = mkdtempSync(join(tmpdir(), 'pin-lock-'))
    writeFileSync(join(dir, 'pnpm-lock.yaml'), after)
    expect(readLockedReviewerVersion(dir)).toBe('9.8.7')
  })

  it('refuses a lock that does not hold the expected reviewer version', () => {
    expect(() => pinReviewerLock(LOCK, { from: '0.0.1', to: '9.8.7', integrity: INTEGRITY })).toThrow(/0\.0\.1/)
  })
})

describe('lockDiffOnlyReviewer', () => {
  it('accepts the text pin', () => {
    const after = pinReviewerLock(LOCK, { from: FROM, to: '9.8.7', integrity: INTEGRITY })
    expect(lockDiffOnlyReviewer(LOCK, after)).toEqual({ ok: true, others: [] })
  })

  it('names an edge another package moved, which a package-key guard misses', () => {
    const moved = pinReviewerLock(LOCK, { from: FROM, to: '9.8.7', integrity: INTEGRITY }).replace('      zod: 4.6.6', '      zod: 4.6.7')
    expect(lockDiffOnlyReviewer(LOCK, moved)).toEqual({ ok: false, others: ['      zod: 4.6.7'] })
  })

  it('rejects a lock whose line count changed', () => {
    expect(lockDiffOnlyReviewer(LOCK, LOCK + '\nextra: 1\n').ok).toBe(false)
  })
})

describe('pinning another package of the profile', () => {
  const SKILLS = '@ddtcorex/maestro-skills'
  const SKILLS_FROM = /'@ddtcorex\/maestro-skills@(\d+\.\d+\.\d+)':/.exec(LOCK)![1]

  it('moves only that package, keeping its caret specifier', () => {
    const after = pinReviewerLock(LOCK, { name: SKILLS, from: SKILLS_FROM, to: '9.8.7', integrity: INTEGRITY })
    const a = LOCK.split('\n')
    const changed = after.split('\n').filter((line, i) => line !== a[i])
    expect(changed).toEqual([
      '        specifier: ^9.8.7',
      expect.stringMatching(/^ {8}version: 9\.8\.7\(/),
      "  '@ddtcorex/maestro-skills@9.8.7':",
      `    resolution: {integrity: ${INTEGRITY}}`,
      expect.stringMatching(/^ {2}'@ddtcorex\/maestro-skills@9\.8\.7\(.*\)':$/),
    ])
    expect(lockDiffOnlyReviewer(LOCK, after, SKILLS)).toEqual({ ok: true, others: [] })
    expect(lockDiffOnlyReviewer(LOCK, after).ok).toBe(false)
  })
})

describe('dependenciesMatch', () => {
  it('ignores key order', () => {
    expect(dependenciesMatch({ dependencies: { a: '1', b: '2' } }, { dependencies: { b: '2', a: '1' } })).toBe(true)
  })

  it('sees a changed peer range', () => {
    expect(dependenciesMatch({ peerDependencies: { c: '~4.1.0' } }, { peerDependencies: { c: '~4.2.0' } })).toBe(false)
  })
})

describe('release-pin-and-image pin step', () => {
  it('pins by editing the reviewer lines, never by letting pnpm re-resolve the profile', () => {
    const wf = readFileSync(new URL('../.github/workflows/release-pin-and-image.yml', import.meta.url), 'utf8')
    const step = wf.slice(wf.indexOf('- name: Pin the reviewer in profiles/reviewer-ci'), wf.indexOf('- name: Assert pin-only diff'))
    expect(step).toContain('pinReviewerLock')
    expect(step).toContain('dependenciesMatch')
    expect(step).not.toMatch(/pnpm[^\n]*(update|install)/)
    expect(wf).toContain('lockDiffOnlyReviewer')
  })
})
