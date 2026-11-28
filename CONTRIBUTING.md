# Working in this repo

The company's website: a Next.js App Router site exported to static HTML (`output: 'export'`) and
served from Cloudflare Workers as static files. There is no server at runtime.

Run `pnpm check` and `pnpm build` before calling a change finished.

This is a recent major version of Next.js, and some conventions have changed. The docs that match
the installed version are in `node_modules/next/dist/docs/`.

## Rules

**The business name lives in one file.** Never type the trading name, legal name, short name or
domain anywhere except `site.config.ts`. Read them from `@/lib/site`, or use `<Brand />` in copy.
`pnpm check:brand` fails the build otherwise. Internal names (packages, tokens, classes, the
Cloudflare project) stay neutral for the same reason. The business is going to be renamed.

**Static only.** Nothing that needs a server: no cookies, headers, redirects, rewrites, server
actions, proxy, or image optimisation with the default loader. Route handlers are `GET` only and
export `dynamic = 'force-static'`. A generated file needs its extension in the route path
(`src/app/share.png/route.tsx`), because the host picks the content type from it.

**Styling.** CSS Modules, with tokens as custom properties in `src/styles/tokens.css`. Token names
describe a role, never the brand. Sizes are fluid, using `clamp()`. No CSS-in-JS and no utility
framework.

**Motion.** Sparing, and always with a `prefers-reduced-motion` version. Anything that responds to
hover also responds to keyboard focus and touch. No content is hidden behind an interaction.

**Design.** The direction is editorial: large type, a lot of space, a restrained palette. No
gradient heroes, glows, glass panels, grids of icon cards, uniform rounded cards with soft
shadows, labels in capitals above headings, or arrows on links.

**Copy.** First person singular, plain and specific.

**Commits.** Short, imperative messages.
