# Working in this repo

The company's website: a Next.js App Router site exported to static HTML (`output: 'export'`) and
served from Cloudflare Workers as static files. There is no server at runtime.

Run `pnpm check` and `pnpm build` before calling a change finished.

This is a recent major version of Next.js, and some conventions have changed. The docs that match
the installed version are in `node_modules/next/dist/docs/`.

## Rules

**The business name lives in one file.** Never type the trading name, legal name, short name or
domain anywhere except `site.config.ts`. Read them from `@/lib/site`, or use `<Brand />` in copy.
`pnpm check:brand` fails the build otherwise. Internal names (packages, tokens, classes) stay
neutral for the same reason. The business is going to be renamed. The Cloudflare project is named
after this repo, and `wrangler.jsonc` has to carry the same name.

**Static only.** Nothing that needs a server: no cookies, headers, redirects, rewrites, server
actions, proxy, or image optimisation with the default loader. Route handlers are `GET` only and
export `dynamic = 'force-static'`. A generated file needs its extension in the route path
(`src/app/share.png/route.tsx`), because the host picks the content type from it.

**Styling.** CSS Modules, with tokens as custom properties in `src/styles/tokens.css`. Token names
describe a role, never the brand. Sizes are fluid, using `clamp()`. No CSS-in-JS and no utility
framework.

**Motion.** Driven by the visitor: the pointer and the scroll. Everything has a
`prefers-reduced-motion` version that shows the finished state. Anything that responds to hover
also works without it, and no content is hidden behind an interaction.

**3D.** The scene lives in `src/components/hero/` and is loaded with a dynamic import, so three.js
and the physics engine stay out of the first download. Keep it that way. The page has to read
properly with the flat logo alone.

**Design.** Dark and cinematic. Everything drawn is in two colours, the charcoal and off-white of
the logo. The only other colour is light: the lamps in the 3D scene. Shapes
come from the logo: its lean, its cut corners, its counter. No gradients, glows, glass panels,
grids of icon cards, uniform rounded cards with soft shadows, labels in capitals above headings,
or arrows on links.

**Copy.** The company speaks as "we". Plain and specific.

**Commits.** Short, imperative messages.
