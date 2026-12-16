## Summary

Describe the change in 2–3 bullets.

## Why

Explain the problem this PR solves and why this approach was chosen.

## Changes

- [ ] Code updated (`src/host/`: engine, orchestrator, forge, CI trigger or resolve job)
- [ ] Tests added or updated (`tests/`, vitest)
- [ ] Documentation updated (`README.md` / `CONTRIBUTING.md` if needed)
- [ ] `lib/` rebuilt (`pnpm build`)

## Validation

Paste exact commands and outcomes (do not claim verified without evidence):

```bash
pnpm verify
pnpm test
pnpm build
```

## Linked Issues

Fixes #

## Checklist

- [ ] Branch is `feat/...`, `fix/...`, or `docs/...` off `master` (no direct commits to `master`)
- [ ] Commits follow Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`) in imperative mood
- [ ] Followed the 3-phase workflow (brainstorm, plan, TDD execution) where applicable
- [ ] `pnpm verify` / `pnpm test` / `pnpm build` are green
- [ ] `private: false` still set in `package.json` (public package — never `private: true`)
