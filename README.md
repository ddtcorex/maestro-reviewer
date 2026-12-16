# @ddtcorex/maestro-reviewer

The Maestro merge-request review engine and its GitLab CI flow: reviewer and
auditor agents, comment and finding posting, review history and signals, the
`resolve` job, the reviewer Docker image and the CI templates.

## What it provides

- **Review engine** (`src/host/engine.ts`, Cordis row `maestro-review-engine`,
  service `reviewEngine`): one review run from an explicit configuration
  (GitLab URL, token and bot username, model, agent timeout, profile) and a
  code access mode: `diff` (the GitLab diff only) or `clone` (the source
  cloned at the head SHA).
- **Forge boundary** (`src/host/forge/`): the engine reaches GitLab only through
  `ReviewForge`, implemented in `forge/gitlab/`.
- **Findings, history and signals**: findings come only through the
  `report_review_findings` tool of tool-only review agents; history and the
  running and final MR markers are tracked per MR.
- **Review tools** (workspace search, Magento and Hyva scans, query-log stats,
  GitLab diff tools) mounted into review runs, and the bundled
  `dsh-native-tools` skill (row `maestro-review-host`).

## CI reviewer

The pipeline runs headless from GitLab CI: a shared reviewer project (holds
secrets and the image) serves any number of source projects through a small
bridge job.

- **Trusted trigger.** The reviewer project forbids pipeline variables, and a
  `resolve` job asks GitLab which MR triggered it, so a source project can
  never change what the reviewer runs or where its secrets go. The pipeline
  file lives in a separate Maintainer-only config project, so every developer
  can trigger a review while only Maintainers can change what receives the
  keys.
- **Per-project providers.** Each source project can bring its own AI provider
  and key (`openai`, `anthropic`, `gemini`, `openrouter`, `deepseek` presets or
  any OpenAI-compatible endpoint), set as reviewer variables scoped
  `review/<project id>`; a require switch guarantees a paying project never
  falls back to the default key.
- **Per-repository settings.** A `.maestro-review.yml` on the target branch
  sets the profile, extra ignore globs, project rules, the minimum severity
  to post, the comment language and the fan-out thresholds; an MR cannot
  change the settings its own review runs with.
- **Safe input.** Secrets and personal data are redacted before any model
  call, and generated, vendored and lock files never reach the model; large
  MRs are reviewed in parallel parts, re-pushes only by their interdiff.
- **Quiet re-reviews.** A push that leaves the MR's own patch unchanged (a
  rebase, a base merge) is skipped; a reply that only restates an open
  finding on code nobody touched since is not posted, and neither is one in
  a thread a person answered, unless the code there changed.
- **MR commands.** `/maestro explain`, `/maestro fix` (a GitLab suggestion
  block), `/maestro rereview [path]` and `/maestro dismiss [CODE]`, answered
  by the next review job; a code a project keeps dismissing is muted. A
  dedicated bot user is recommended; on a shared account the reviewer tells
  its own notes apart by its markers, so the person's commands still count.
- **Optional gate and reports.** `REVIEW_GATE=blocking` fails the review job
  while the MR has an open blocking thread; a Code Quality artifact and a
  scheduled periodic report (findings, tokens, tool calls per project).
- **Quick** runs diff-only for `generic` with the `lean-review` checklist (or
  on a checkout when `REVIEW_PROFILE` names another profile); **deep** runs
  once per head SHA on the `maestro-review::deep` label, cloning the MR head
  with a static-only audit.

Step-by-step GitLab setup, the access each user and token needs, every
variable with its scope and flags, daily use, and troubleshooting: [`docs/ci-reviewer-setup.md`](docs/ci-reviewer-setup.md).
How to create the bot account, role it and rotate its token:
[`docs/bot-identity.md`](docs/bot-identity.md).
Templates live in `templates/`, the image in `docker/`.

## Install

The reviewer image installs the package through
`profiles/reviewer-ci/package.json`. The package is a DSH bundle:
`cordis.patch.yml` mounts the skill provider (row `maestro-review-host`) and
the `reviewEngine` service (row `maestro-review-engine`), and the reviewer-ci
profile adds the CI trigger.

## Development

```sh
pnpm install
pnpm verify        # tsc --noEmit
pnpm build         # tsc -> lib/
pnpm test          # vitest run
```

See AGENTS.md for conventions (trust model, forge boundary, secrets handling,
live-validation rules).

## Release

A release ships two artifacts in lockstep: the npm package and the
`ddtcorex/maestro-reviewer` Docker image. The checklist in
[AGENTS.md](AGENTS.md) covers the prep PR, the tag push, the pin PR and the
CI image publish, plus the local checks required before a tag.

## License

MIT
