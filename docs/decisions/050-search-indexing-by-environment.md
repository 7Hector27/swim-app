# ADR 050: Only production is indexable by search engines

**Status:** accepted
**Date:** 2026-12-31

## Decision

`apps/web/src/lib/searchIndexing.ts` decides what search engines may list, from an explicit `NEXT_PUBLIC_APP_ENV`.

- Anything other than `NEXT_PUBLIC_APP_ENV=prod` (dev, previews, local builds, or the variable missing) sends `X-Robots-Tag: noindex, nofollow` on every response and publishes an empty sitemap.
- Production sends that header only on signed-in pages and on personal links (`/invite`, `/claim`, `/auth`, `/calendar`). Its sitemap lists public pages only.

## Why

- `VERCEL_ENV` says which kind of Vercel deployment this is, not which site. If `dev` is ever set as a production branch it would report `production` and become indexable. An explicit value can't change by accident, and matches the API's `APP_ENV`.
- The cost is one variable to set on the production site. Forgetting it keeps production out of search, so it is on the launch checklist.
- An unknown environment is hidden, not exposed.
- `robots.txt` blocks nothing, on dev too. A blocked crawler never sees the noindex header and can still list the URL.
