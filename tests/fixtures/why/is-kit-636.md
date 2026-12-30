## Summary

Make default borders use the `--border` token and remove a dead hover override.

## Description

**Problem:**

- `*, *::before, *::after { border-color: rgb(var(--primary)); }` forced every default border to `--primary`, so editing `--border` had no effect.
- `.group:hover .group-hover\:text-primary { color: inherit !important; }` targets a class that no component uses: `grep -rn "group-hover:text-primary" docs/app docs/components docs/lib docs/content` returns no hits. It is dead CSS that would also override that utility with `!important` if someone used it.

**Fix:**

- Default border color is now `rgb(var(--border))`.
- Deleted the dead `.group-hover\:text-primary` rule.
- Kept `a:hover { color: inherit }`; it is live for links.

**Visual impact:** Almost none today. `--border` is `133 170 85` and `--primary` is `124 170 74`, nearly the same green, so borders shift by a few channel values. The token now controls borders as intended.

## Related issue

None

## Checklist

- [x] I read the related issue and its acceptance criteria, if any
- [x] This change stays focused on the requested scope
- [ ] I added or updated tests/docs where applicable
- [x] I ran the relevant checks: `pnpm lint` (oxlint on docs), `pnpm build`, docs `tsc --noEmit`, docs `next build`; `pnpm test` and `pnpm test:types` not run (no library change)
