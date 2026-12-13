**What this changes**

**Why** (the layout or case it fixes, described in general terms)

**Benchmark totals before → after** (only when parsing or scoring changes; totals only, never per-résumé output)

**Checklist**
- [ ] `npm run typecheck && npm test && npm run build` pass
- [ ] A test on a synthetic résumé fails without this change and passes with it
- [ ] The rule is general: it does not depend on one résumé's names, words or layout
- [ ] No real résumé, its text or output made from it is in this pull request
- [ ] `CHANGELOG.md` notes any visible change
