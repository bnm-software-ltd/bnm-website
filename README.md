# Company website

Source for the studio's website. It is a Next.js site built to static HTML and served from
Cloudflare, so there is no server to run.

At the moment it serves a holding page while the full site is built.

## Run it

You need Node 22.18 or later and pnpm.

```bash
pnpm install
pnpm dev        # local development at http://localhost:3000
pnpm build      # static export to ./out
pnpm preview    # serve ./out the way Cloudflare will
```

## Checks

CI runs these on every pull request, and `pnpm check` runs the first four locally.

| Command             | What it checks                                     |
| ------------------- | -------------------------------------------------- |
| `pnpm typecheck`    | TypeScript, in strict mode                         |
| `pnpm lint`         | ESLint with the Next.js rules                      |
| `pnpm format:check` | Prettier formatting                                |
| `pnpm check:brand`  | The business name only appears in `site.config.ts` |
| `pnpm build`        | The site builds and exports                        |

## Renaming the business

The trading name, legal name, domain and email address live in `site.config.ts` and nowhere else.
Page titles, the share image, the favicon, structured data, the sitemap and the legal line are all
generated from it.

To rename:

1. Edit `site.config.ts`.
2. Run `pnpm check:brand` to confirm nothing else mentions the old name.
3. Deploy, then attach the new domain in Cloudflare and redirect the old one to it.

In copy, use the `<Brand />` component instead of typing the name.

## Deploying

The site deploys to Cloudflare Workers as static files. `wrangler.jsonc` points Cloudflare at
`./out`.

With Cloudflare's Git integration, set the build command to `pnpm build` and the deploy command to
`npx wrangler deploy`. Pushes to `main` go to production and pull requests get preview addresses.

To deploy by hand: `pnpm build && pnpm deploy`.

## Where things are

```
site.config.ts        business name, domain, contact and company details
src/app/              pages, and routes that generate the icon and share image
src/components/       shared components
src/lib/              config access, palette and image helpers
src/styles/           design tokens and base styles
src/fonts/            the typeface, with its licence
scripts/              the brand check and a screenshot helper
```

The conventions for working here are in `CONTRIBUTING.md`.

## Licence

The code is public to read. It is not open source: the design, copy and images remain the
property of the company. The Archivo typeface in `src/fonts/` is used under the SIL Open Font
License, included alongside it.
