## Summary

Delete dead UI code in the docs site: the `Label` component, the `CardContent` and `CardFooter` exports, the `.dark` CSS token block, and the `@radix-ui/react-label` dependency.

## Description

**Problem.** Several shadcn-generated pieces were never used. They add maintenance surface, a dependency, and a second set of colour tokens that can drift from `:root`.

**Evidence.**

- `Label`: `grep -rn "ui/label"` finds no importer. `@radix-ui/react-label` was imported only by `docs/components/ui/label.tsx`.
- `CardContent`, `CardFooter`: `grep -rnE "CardContent|CardFooter"` matches only `docs/components/ui/card.tsx`.
- `.dark`: no `next-themes`, no `classList`, no `'dark'`/`"dark"` string, and no `dark:` utility (the only `dark:` use was in `code-block.tsx`, handled in a separate PR). Nothing ever adds a `dark` class, so the block never applies. It was a near copy of `:root`.

**Fix.**

- Delete `docs/components/ui/label.tsx`.
- Remove `CardContent` and `CardFooter` and their exports from `card.tsx`.
- Remove the `.dark { ... }` block from `docs/app/globals.css`.
- Remove `@radix-ui/react-label` from `docs/package.json`. The lockfile also drops its transitive packages (`react-primitive`, `react-slot`, `react-compose-refs`), which only it used.

**Not removed.** `docs/components/api-reference/preview.tsx` is still used: `APIReferencePreview` is imported by `docs/components/landing-page/home-page.tsx`. It is not dead code, so it stays.

**Impact.** No rendered change. 154 lines removed, one dependency removed. The lockfile diff is limited to the removed packages.

## Related issue

None

## Checklist

- [x] I read the related issue and its acceptance criteria, if any
- [x] This change stays focused on the requested scope
- [x] I added or updated tests/docs where applicable
- [x] I ran the relevant checks: oxlint on docs, `pnpm build`, docs `tsc --noEmit`, docs `next build`; `pnpm test` and `pnpm test:types` not run (no library change)
