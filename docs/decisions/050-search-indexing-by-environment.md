# ADR 050: Only production is indexable by search engines

**Status:** accepted
**Date:** 2026-12-31

## Decision

`apps/web/src/lib/searchIndexing.ts` decides what search engines may list, from Vercel's own `VERCEL_ENV`.

- Anything other than `VERCEL_ENV=production` (dev, previews, local builds, or the variable missing) sends `X-Robots-Tag: noindex, nofollow` on every response and publishes an empty sitemap.
- Production sends that header only on signed-in pages and on personal links (`/invite`, `/claim`, `/auth`, `/calendar`). Its sitemap lists public pages only.

## Why

- `dev` deploys as a Vercel preview and `main` as production, so there is no new variable to set or forget.
- An unknown environment is hidden, not exposed.
- `robots.txt` blocks nothing, on dev too. A blocked crawler never sees the noindex header and can still list the URL.
