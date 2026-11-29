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
tips its top towards the camera, and the camera goes in through it. Inside is a tunnel in four
stretches, each running into the next:

- marbled colour
- a fast lattice of lines of light
- a dark hall, lit through tall slots in its walls, with a polished floor
- a bright, still corridor in one soft colour, lit through leaning doorways, which fades into
  mist at its far end

Just before the end of the last one the camera turns to look back the way it came, and it leaves
by backing out through the opening in the logo's bowl, which is left standing as the logo.

The hero's own pieces fly through it, in whatever shape and finish the hero is set to. They travel
ahead of the camera and never keep still: each circles the middle of the tunnel, swings in and
out, runs on ahead and drops back, and is slow to follow when the page moves quickly. They move
away from the pointer and scatter on a click. None of them is ever made to appear or vanish. They
fly in past the camera as it enters, and near the end the camera goes on through them and leaves
them behind, so the corridor is empty when it turns to go.

Among the pieces are larger sheets, one for each of the first four projects in
`src/content/home.ts`, with the project on the front. One at a time, one in each stretch, a sheet
comes to the camera and is held in the middle of the view, with the project's name in the corner
of the screen, and is then let go by. `SHOWINGS` in `PassageScene.tsx` says where in the scroll
each one happens. For now the sheets carry the same stand-in artwork as the tiles under the
featured work, which `artwork.ts` paints from `src/components/work/compositions.ts`. When a
project has a real image, `artwork.ts` is the one place to load it.

The sheets and the pieces are solid to each other. A piece that meets a sheet is stopped and
knocked away tumbling, the sheet is shoved and tipped a little by the knock, and two pieces that
meet push each other apart. None of this uses the physics engine the hero does. It is a few
lines of arithmetic in `PassageScene.tsx`, which is all that things following set paths need.

The section in `src/components/passage/` is about eighteen screens tall and holds its scene in
view for all of that, so the scroll is what moves the camera. `SCREENS` in `journey.ts` sets the
length, and the timings in `PassageScene.tsx` are written in screens.

The tunnel is not a model. `tunnel.ts` holds a shader that works out, for every pixel, where its
line of sight meets the wall of a long bending tube and what the wall looks like there. Its
colours are the colours of the hero's lights.

Anyone who has asked for reduced motion, or has no WebGL, does not get the section. Their page
goes straight from the statement to the work.

## Sound

There is music across the whole page: four chords going round, quiet everywhere except on the way
through the logo, where it swells and gets brighter and busier the further in the camera is. It
has a beat in the first two stretches of the tunnel, which stops for the last two, and a rush of
air that follows how fast the page is scrolled. Each project shown in the tunnel is marked as
well: a breath of air and three rising bells as its sheet comes to the camera, and the air falling
away with two bells coming down as it goes, all in whatever chord is sounding. The hero adds two
sounds of its own: a clink when pieces strike each other, and a low pulse on a click.

`src/components/passage/score.ts` builds the music and `src/components/hero/sound.ts` the other
two. All of it is made in the browser as it plays, and there are no audio files.

Browsers only allow sound after a click, tap or key press, so the page is silent until then. The
sound button stays in the bottom right corner of the screen all the way down the page, and the
choice is remembered.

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
