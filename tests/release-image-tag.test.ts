import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

interface Step { name: string; id?: string; if?: string; run?: string }
const steps = (parse(readFileSync('.github/workflows/release-pin-and-image.yml', 'utf-8')) as {
  jobs: Record<string, { steps: Step[] }>
}).jobs['build-and-push-image']!.steps
const guard = steps.findIndex(s => s.id === 'released')

/** Runs the guard step as the runner would, with Docker Hub answering `status`. */
function runGuard(status: string) {
  const dir = mkdtempSync(join(tmpdir(), 'image-tag-'))
  writeFileSync(join(dir, 'curl'), `#!/bin/sh\necho "$@" >> "${dir}/args"\nprintf '%s' '${status}'\n`)
  chmodSync(join(dir, 'curl'), 0o755)
  const output = join(dir, 'output')
  writeFileSync(output, '')
  const script = steps[guard]!.run!.replaceAll('${{ steps.version.outputs.version }}', '0.24.0')
  const result = spawnSync('bash', ['-e', '-c', script], {
    encoding: 'utf-8',
    env: { PATH: `${dir}:${process.env.PATH}`, GITHUB_OUTPUT: output },
  })
  return { code: result.status, output: readFileSync(output, 'utf-8'), args: readFileSync(join(dir, 'args'), 'utf-8') }
}

describe('a released image tag is never overwritten', () => {
  it('publishes a version Docker Hub does not have', () => {
    const run = runGuard('404')
    expect(run).toMatchObject({ code: 0, output: 'publish=true\n' })
    expect(run.args).toContain('/repositories/ddtcorex/maestro-reviewer/tags/0.24.0')
  })

  it('skips a version that is already published', () => {
    expect(runGuard('200')).toMatchObject({ code: 0, output: 'publish=false\n' })
  })

  it('fails closed when Docker Hub gives no clear answer', () => {
    for (const status of ['500', '429', '000']) expect(runGuard(status), status).toMatchObject({ code: 1, output: '' })
  })

  it('gates every later step on the check', () => {
    expect(guard).toBeGreaterThan(0)
    for (const step of steps.slice(guard + 1)) expect(step.if, step.name).toBe("steps.released.outputs.publish == 'true'")
  })

  it('pushes the version tag last, so a rerun after a failed push is not skipped', () => {
    const pushes = steps.find(s => s.name === 'Push both tags')!.run!.match(/docker push .*/g)!
    expect(pushes[0]).toContain(':latest')
    expect(pushes[1]).toContain('steps.version.outputs.version')
  })
})
