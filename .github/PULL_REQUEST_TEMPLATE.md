## Summary

- What changed and why?

## Security & Boundary Review

- [ ] No browser/engine imports added to `packages/` or `apps/` (`npm run check:boundaries` passes)
- [ ] No raw tokens, pairing codes, or local absolute paths committed
- [ ] Consent, origin scope, capability, and isolation invariants preserved

## Verification

- [ ] `npm run lint` & `npm run format:check`
- [ ] `npm run typecheck`
- [ ] `npm test`
- [ ] Windows native E2E (`npm run e2e` / `npm run test:regression`) if applicable
