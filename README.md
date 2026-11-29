# Company website

Source for the studio's website. It is a Next.js site built to static HTML and served from
Cloudflare, so there is no server to run.

The home page opens on the logo in 3D, with loose pieces drawn in around it that react to the
pointer. Below that is a short statement with a line that draws itself as you scroll, then the
featured work. The copy and the projects are stand-ins for now.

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

## Changing the logo, copy and projects

The logo is stored as a list of points in `src/lib/mark.ts`. The flat mark, the favicon, the share
image and the 3D model are all drawn from it, so a new logo means editing that one file.

The home page's words and its list of projects are in `src/content/home.ts`.

## The 3D scene

The scene in `src/components/hero/` uses three.js with a physics engine, which together are a
large download. They load after the page has painted, and the flat logo stands in until they
arrive. Anyone who has asked their system for reduced motion, or whose browser has no WebGL, keeps
the flat logo.

## The tunnel

Between the opening statement and the work, the logo comes back, turns once as the page scrolls,
tips its top towards the camera, and the camera goes in through it and down a tunnel of moving
colour. The section in `src/components/passage/` is several screens tall and holds its scene in
view for all of that, so the scroll is what moves the camera.

The tunnel is not a model. `tunnel.ts` holds a shader that works out, for every pixel, where its
line of sight meets the wall of a long bending tube and what colour the wall is there. Its colours
are the colours of the hero's lights. The shards flying through it are black lacquer, like the
hero's pieces, and mirror the wall.

Anyone who has asked for reduced motion, or has no WebGL, does not get the section. Their page
goes straight from the statement to the work.

## Sound

The hero makes two sounds: a clink when pieces strike each other, and a low pulse on a click. The
tunnel has music: four chords going round, which get brighter and busier the further in the camera
is, with a rush of air that follows how fast the page is scrolled. `src/components/hero/sound.ts`
builds the first two and `src/components/passage/score.ts` the music. All of it is made in the
browser as it plays, and there are no audio files.

Browsers only allow sound after a click, tap or key press, so the page is silent until then. The
"Sound on" button at the foot of the hero, and again in the corner of the tunnel, turns it off,
and the choice is remembered.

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
src/components/       the header, footer and the sections of the home page
src/content/          copy and projects for the home page
src/lib/              config access, the logo's geometry, palette and image helpers
src/styles/           design tokens and base styles
src/fonts/            the typeface, with its licence
scripts/              the brand check and a screenshot helper
```

The conventions for working here are in `CONTRIBUTING.md`.

## Licence

The code is public to read. It is not open source: the design, copy and images remain the
property of the company. The Saira typeface in `src/fonts/` is used under the SIL Open Font
License, included alongside it.
