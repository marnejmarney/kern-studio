# 3D scenes: how they are built

The four concept sites (NOIR, VANTA, FORMA, MD KERN VOICE) and their cards on
the homepage show live three.js scenes. All models are made by the scripts in
`scripts/models/` with Blender; nothing is downloaded.

| Scene name | Concept page | Component |
| --- | --- | --- |
| `restaurant` | `/koncepty/restaurant/`, `/en/concepts/restaurant/` | `ConceptRestaurant.astro` |
| `automotive` | `/koncepty/automotive/`, `/en/concepts/automotive/` | `ConceptAutomotive.astro` |
| `real-estate` | `/koncepty/real-estate/`, `/en/concepts/real-estate/` | `ConceptRealEstate.astro` |
| `ai-voice` | `/koncepty/ai-voice/`, `/en/concepts/ai-voice/` | `ConceptAiVoice.astro` |

## Files

- `src/three/core/` shared runtime. Read `types.ts` first, then `stage.ts`, `rig.ts`, `film.ts`, `studio.ts`, `load.ts`.
- `src/three/boot.ts` what a page imports. Tiny; loads three.js and the scene only when needed.
- `src/three/<scene>/scene.ts` exports `create(ctx)` and returns a `SceneInstance`.
- `src/components/Stage.astro` poster image + place for the canvas + overlay slot.
- `src/assets/models/<scene>/` optimised `.glb` and `.webp` files, imported with `?url`.
- `src/assets/posters/<scene>-wide.jpg` (2400x1200), `-portrait.jpg` (1080x1440), `-preview.jpg` (1600x1050, homepage card).
- `scripts/models/` Blender scripts, `kern_blender.py` (helpers), `optimize.mjs` (compression).
- `src/assets/images/scene-*.jpg` close-ups for the picture strip on the homepage (`DiamondStrip.astro`), retaken with `node scripts/3d-lab/tiles.mjs`.
- `scripts/3d-lab/` this workshop: `shoot.mjs` (a scene on its own), `page.mjs` (a real page), `tiles.mjs` (the close-ups), `test/` (small complete example).

## The scene contract

```ts
export async function create(ctx: SceneContext): Promise<SceneInstance<MyApi>>
```

- `ctx.quality` is `high` (desktop graphics card), `medium` (integrated graphics, good phones) or `low` (old phones). `high` and `medium` draw through `Film` (HDR, bloom, tone mapping) and must expose `target: film.output`; `low` renders directly.
- `ctx.mode` is `hero` (concept page) or `preview` (homepage card). The homepage draws **all four scenes with one shared renderer**, so set tone mapping, exposure, shadow and clear settings only in `setup(renderer)`, which is called every time the scene takes over, and leave no other renderer state changed after `render()`.
- `update(dt, time, input)` moves things. `input` has the eased pointer (`px`, `py`), drag with inertia (`dragX`, `dragY`), page scroll (`scroll`) and the progress through a pinned track (`track`).
- `resize(w, h, dpr)` is called for every size change. Portrait screens get their own framing through `View.portrait` in the `CameraRig`.
- `ctx.reducedMotion`: no idle motion, no automatic camera flights longer than a short fade; frames are drawn only after `ctx.invalidate()` or input. Call `invalidate()` in every api function that changes the picture.
- `api` is what the page may call. Offer `view(name, seconds)` so that `shoot.mjs --view` works.
- `dispose()` frees everything the scene made.
- Drawing with a material the graphics driver has not seen yet stops the page until it is compiled. The stage compiles everything in `instance.scene` in the background; whatever a scene draws on its own before that needs the same care: `await precompile(renderer, materials, geometry, target)` (`core/precompile.ts`) for painted textures and extra passes, `await warmStudio(renderer)` (`core/studio.ts`) before the first reflection map.

On a page:

```astro
<Stage id="x-stage" poster={wide} portrait={portrait} alt={t.stageAlt} eager interactive class="x-stage">…overlay…</Stage>
<script>
  import { bootStage } from '@/three/boot';
  const el = document.querySelector<HTMLElement>('#x-stage');
  if (el) bootStage(el, { scene: () => import('@/three/x/scene'), interactive: true, track }).then((stage) => { /* null = poster stays */ });
</script>
```

Overlays inside the stage: anything that must stay clickable or selectable needs
`pointer-events: auto`; text blocks that should let drags through get
`pointer-events: none`. Controls that act on the scene must be hidden or
disabled while the poster is showing (`.stage:not(.is-live)`).

### Homepage cards

`src/three/gallery.ts` (tiny, called by `Work.astro`) and `src/three/core/gallery.ts`
run all four scenes in `preview` mode on **one** WebGL context. Every frame is
copied into the 2D canvas of its card, so a card that is not in front keeps its
last frame and a scene can be unloaded without a visible trace (phones keep two
scenes in memory, computers four). `px` follows the pointer and also the card's
position on the screen, which makes each card behave like a window. Old phones,
reduced motion and data saver show only the `-preview.jpg` renders.

## Making a model

1 unit = 1 metre, real-world sizes. Blender is Z up; the export is Y up, so
Blender `(x, y, z)` becomes three.js `(x, z, -y)`.

```bash
"/c/Program Files/Blender Foundation/Blender 5.2/blender.exe" -b --factory-startup -P scripts/models/<scene>.py -- <out dir> > <out dir>/log.txt 2>&1
node scripts/models/optimize.mjs <out dir>/x.glb src/assets/models/<scene>/x.glb --texture 1024
node scripts/models/optimize.mjs <out dir>/light.png src/assets/models/<scene>/light.webp --texture 2048 --quality 88
```

- Blender prints nothing useful when piped; write to a log file and grep `KERN`, `Error`, `Traceback`.
- Materials are found by name in the scene code, so give every material a clear, unique name.
- Normals are stored with 8 bits. That is enough for walls, wood and cloth, but car paint, lacquer and glass then reflect in visible ripples: pack those with `--normals 14`.
- `--keep-names` keeps objects separate (parts that move or change). Without it, static meshes with the same material are merged into few draw calls.
- Repeated things (chairs, glasses, bottles, leaves, grass) belong in one `InstancedMesh`, or merged and baked if they are few.
- UV layer 0 is for materials, layer 1 (`Lightmap`) for baked light: `lightmap_uv()`, `bake_light()` (returns and prints `peak`), then `applyLightmap(material, texture, peak)`. **Join static objects before baking**; Cycles bakes object by object and a joined mesh is many times faster.
- Baked light contains only the diffuse part. Reflections come from `scene.environment`: build one with `studioEnvironment()` or capture the lit scene itself with `captureEnvironment()`.
- Two heavy Blender jobs run at once on this computer; `use_gpu()` waits for a free place by itself.
- Fonts, textures and patterns: generate them (Blender procedural textures baked to images, canvas, shader code).

## Looking at it

```bash
node scripts/3d-lab/shoot.mjs automotive --out <dir> --view hero,side --sheet          # final look
node scripts/3d-lab/shoot.mjs automotive --out <dir> --look clay --turn 8 --dist 7 --sheet
node scripts/3d-lab/shoot.mjs automotive --out <dir> --quality medium --igpu --perf      # speed on weak graphics
node scripts/3d-lab/page.mjs koncepty/automotive/ --out <dir> --scroll 0,900,1800 --fps
node scripts/3d-lab/page.mjs en/concepts/automotive/ --mobile --out <dir> --full
```

The servers must be running: `lab` on port 4331, `dev` on port 4330
(`.claude/launch.json`). All options are listed at the top of each script. At
most three test browsers run at once; further ones wait. Timings taken while
other jobs run are too high; take the lowest of a few runs.

`?stage=low|medium|high|off` in a page address forces a quality tier or the
poster, and exposes the stage as `window.__stages[0]`.

## Budgets

| | high | medium | low |
| --- | --- | --- | --- |
| Triangles on screen | 250 k | 150 k | 90 k |
| Draw calls | 120 | 100 | 60 |
| Frame time | | 8 ms on the Intel chip, 1440x900 (`--igpu`) | |

Files per scene: about 1 MB in total on desktop, less on phones (load smaller
textures or models by quality). Scene code under 40 kB gzipped, without
three.js. Import only what is used, from `three` and `three/addons/...`.

## Car model contract (`automotive`)

One `.glb`, nose towards **+Z** in three.js (**-Y** in Blender), up +Y, tyres
touching y = 0, origin on the ground in the middle between the axles, real size
in metres.

- Separate nodes with their origin at the hub: `Wheel_FL`, `Wheel_FR`, `Wheel_RL`, `Wheel_RR` (rim, tyre, disc: everything that spins) and `Caliper_FL` ... `Caliper_RR` (do not spin). The left side of the car is +X.
- Material names: `Paint`, `Glass`, `Trim` (gloss black), `Plastic` (matt black), `Carbon`, `Chrome`, `Metal`, `Rim`, `Rubber`, `Disc`, `Caliper`, `LampLens` (clear covers), `LampFront` and `LampRear` (glowing parts), `Mirror`, `Interior`, `InteriorAccent`, `Dark` (unlit black behind grilles).
- Optional vertex colours are multiplied in as baked ambient occlusion.

`shoot.mjs car-b` shows `src/assets/models/automotive/car-b.glb` in a neutral
photo studio (`scripts/3d-lab/car/viewer.ts`). Rebuild both files (about 2 minutes;
`<tmp>` is any folder outside the project):

```bash
B="/c/Program Files/Blender Foundation/Blender 5.2/blender.exe"
"$B" -b --factory-startup -P scripts/models/automotive-car-b/build.py -- <tmp>/high.glb ao=48
"$B" -b --factory-startup -P scripts/models/automotive-car-b/build.py -- <tmp>/low.glb low ao=40
node scripts/models/automotive-car-b/pack.mjs <tmp>/high.glb src/assets/models/automotive/car-b.glb
node scripts/models/automotive-car-b/pack.mjs <tmp>/low.glb src/assets/models/automotive/car-b-low.glb
```
