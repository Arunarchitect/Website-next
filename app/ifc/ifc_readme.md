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
| `walk.ts` | Gravity, steps, wall collision, stacking jumps, low-gap dive, Go through |
| `landing.ts` | Where Walk puts you down (nearest level ground in view) and the glide to it |
| `explain.ts` | Explain (labels one by one) and Identify (label at the crosshair) |
| `sun.ts`, `useSun.ts`, `SunPanel.tsx` | Sun position, lighting, site location and north; state; panel |
| `voice.ts` | Reads labels aloud with the browser's speech; picks a female English voice |
| `labels.ts` | Label text: type name, class, size, material, description |
| `electrical.ts` | Electrical labels: tag, comment and height above finished floor |
| `sides.ts` | Distances along the wall from a board to the next object or the end of the wall |
| `placing.ts` | Keeps label cards beside their object; used by Explain, Identify and electrical labels |
| `overlay.ts` | Draws the on-screen labels and measurements into saved photos |
| `motion.ts` | Tilt the phone to look around |
| `arwalk.ts` | Real-scale walking with WebXR |
| `capture.ts` | Focal length framing and PNG export |
| `ifc.css`, `ifc-mobile.css` | Base styles; phone portrait and landscape overrides |

The tool files build their own DOM and are created inside `start()` in the hook. `measure.ts` must be created first, because it owns the `.ifc-mbar` strip the others add buttons to.

Each frame, in `draw()`: `ar.update()`, `motion.update()` (skipped during AR), movement, `photo.update()`, render, `measure.update()`, `explainer.update()`.

## Features

| Feature | Notes |
|---|---|
| Orbit, Pan, Walk, Fly | Default speed: Slow |
| Selection | Focus, Isolate, Hide, properties. Hidden objects can't be picked. |
| Layers | Openings, spaces and type definitions start hidden |
| Section | Single cut or box |
| Sun | Sunlight and shadows for a date, time and place. Reads `IfcSite` latitude/longitude and the context's `TrueNorth`; values set by hand are remembered per file name in the browser. Drawings stay flat. |
| Drawings | `IfcAnnotation` with `EPset_Drawing` become camera presets |
| Measure | Snaps to vertex, edge, face. Free, X, Y, Z, XY, XZ, YZ. Metric or ft-in. |
| Walk physics | Eye 1.6 m, steps up to 0.3 m. Each jump click adds about 0.9 m, also in the air. Gaps from about 1 m high are entered tucked. Doors are passable. |
| Explain, Identify | Walk and Fly only. Objects within 12 m. Moving closes Explain. Speaker button reads aloud; the choice is remembered. |
| Electrical labels | Switches, sockets, lights, fans. Other appliances are left out, as their socket is labelled. Text from `Tag` and the `Comments` property of any `*Elec*` property set, else `Description`. Modules within 9 cm share one card. Heights run from the floor finish (`IfcCovering` FLOORING within 15 cm of the storey level), else from the storey level. Side distances run to the nearest object, cross wall, or the end of the wall; curtains are ignored and doors count as openings. Ceiling lights and fans show the distance from the nearest wall in both directions instead of a height. |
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
| `walk.ts` | `WALK_SPEED`, `STEP_HEIGHT`, `AIR_CONTROL`, `THROUGH_REACH`, `THROUGH_MAX`, `CLIMB`, `DIVE_SPEED` |
| `explain.ts` | `MAX_LABELS`, `MAX_PER_KIND`, `REACH`, `STEP_MS` |
| `electrical.ts` | `MAX_CARDS`, `BOARD_GAP`, `FINISH_REACH`, `SEE_GAP`, `KIND_OF` |
| `voice.ts` | `PREFER_ONLINE`, `RATE`, `PITCH` |
| `arwalk.ts` | `EYE` (keep equal to `walk.ts`), `NUDGE` |
| `capture.ts` | `LENSES`, `ASPECTS`, `LONG_SIDE`, `LABEL_SIDE` (label size in photos) |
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
- Saved photos include the selection highlight. Labels and measurements are included unless the Labels button is off.
- The whole IFC is held in memory and read again for drawing cameras.

## Backend plan (not built)

- Upload the `.ifc` file only, not the Bonsai project folder.
- Store a record per version: project, file, size, hash, uploaded by, date.
- Serve files through an authenticated endpoint, compressed.
- Add published drawings (PDF) as separate attachments if needed.