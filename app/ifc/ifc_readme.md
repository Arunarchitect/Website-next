# IFC Viewer

Browser-based IFC viewer for Bonsai models, built with Next.js and [ifc-lite](https://github.com/LTplus-AG/ifc-lite). Parsing and rendering run in the client.

## Requirements

- A browser with **WebGPU**, on HTTPS or localhost
- `@ifc-lite/parser`, `@ifc-lite/geometry`, `@ifc-lite/renderer` (pin versions; APIs were checked against renderer 9.0.0)
- Real walk: Android Chrome on an ARCore phone with Google Play Services for AR
- Optional sample model at `public/models/test.ifc`

## Files

| File | Role |
|---|---|
| `page.tsx` | File picker, sample download, imports `ifc.css` then `ifc-mobile.css` |
| `IfcViewer.tsx` | UI: modes, menus, joystick, section panel, drawings, info sheet |
| `useIfcViewer.ts` | Engine: loading, render loop, camera, selection, layers, section |
| `ifc-utils.ts` | Types, constants, vector helpers, drawing camera reader |
| `measure.ts` | Tools strip, measuring, translucent section box |
| `walk.ts` | Gravity, steps, wall collision, jump |
| `motion.ts` | Tilt the phone to look around |
| `arwalk.ts` | Real-scale walking with WebXR |
| `capture.ts` | Focal length framing and PNG export |
| `ifc.css`, `ifc-mobile.css` | Base styles; phone portrait and landscape overrides |

The tool files build their own DOM and are created inside `start()` in the hook. `measure.ts` must be created first, because it owns the `.ifc-mbar` strip the others add buttons to.

Each frame, in `draw()`: `ar.update()`, `motion.update()` (skipped during AR), movement, `photo.update()`, render, `measure.update()`.

## Features

| Feature | Notes |
|---|---|
| Orbit, Pan, Walk, Fly | Default speed: Slow |
| Selection | Focus, Isolate, Hide, properties. Hidden objects can't be picked. |
| Layers | Openings, spaces and type definitions start hidden |
| Section | Single cut or box |
| Drawings | `IfcAnnotation` with `EPset_Drawing` become camera presets |
| Measure | Snaps to vertex, edge, face. Free, X, Y, Z, XY, XZ, YZ. Metric or ft-in. |
| Walk physics | Eye 1.6 m, steps up to 0.4 m, jump clears about 1 m. Doors are passable. |
| Tilt look | Drag sideways to re-align |
| Real walk | Drag to rotate, joystick to slide the model onto the site. No gravity or collision. |
| Photo | 14–85 mm lenses, six ratios, portrait/landscape, Level, 2400 px long side |

## Coordinates

IFC is Z-up, the renderer is Y-up: IFC `(x, y, z)` is renderer `(x, z, -y)`. Distances are in metres.

## Keyboard

`0` home, `F` focus, `H` hide, `I` isolate, `Esc` deselect, `W A S D` move, `Space` jump (Walk) or rise (Fly), `E` rise, `Q`/`C` sink, `Backspace` undo measurement.

## Settings

| Where | Values |
|---|---|
| `ifc-utils.ts` | `SPEEDS`, `LOOK_SENS`, `PINCH_GAIN`, `DRAWING_FLIP`, `DEBUG` (set `false` in production) |
| `walk.ts` | `EYE`, `RADIUS`, `STEP`, `JUMP_HEIGHT`, `WALK_SPEED` |
| `arwalk.ts` | `EYE` (keep equal to `walk.ts`), `NUDGE` |
| `capture.ts` | `LENSES`, `ASPECTS`, `LONG_SIDE` |
| `useIfcViewer.ts` | `passable` list, default layers and speed |

## Testing on a phone

```bash
npm run dev
npx cloudflared tunnel --url http://localhost:3000
```

Open the printed address plus the viewer route. If the page doesn't respond, add `allowedDevOrigins: ["*.trycloudflare.com"]` to `next.config`. The link is public, so stop the tunnel afterwards.

## Known limits

- Measurements aren't saved and show through walls. X and Y follow world axes.
- Walk has no head collision. Large models may stutter, as collision rays run on the CPU.
- Real walk drifts over distance and shows no camera picture.
- Saved photos exclude overlays but include the selection highlight.
- The whole IFC is held in memory and read again for drawing cameras.

## Backend plan (not built)

- Upload the `.ifc` file only, not the Bonsai project folder.
- Store a record per version: project, file, size, hash, uploaded by, date.
- Serve files through an authenticated endpoint, compressed.
- Add published drawings (PDF) as separate attachments if needed.