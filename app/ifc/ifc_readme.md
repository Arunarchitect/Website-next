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
| `openables.ts` | Drawers and cupboard shutters that open in Walk and Fly, with a card listing what is inside |
| `voice.ts` | Reads labels aloud with the browser's speech; picks a female English voice |
| `labels.ts` | Label text: type name, class, size, material, description |
| `electrical.ts` | Electrical labels: tag, comment and height above finished floor |
| `linear.ts` | Strip, track and other long lights: kind, length, and how much of it runs through each space. Also their colours and line styles |
| `LinearLegend.tsx` | Legend of those in the Electrical panel, with totals and lengths by space |
| `elevations.ts` | Reads every room (`IfcSpace`): walls seen from inside, openings, furniture, switch boards, ceiling points, distances |
| `elecPdf.ts` | Puts those on A3 sheets for the electrician (jsPDF): pictures with dimensions and notes |
| `elecPicture.ts` | Draws the flat pictures and the perspective views from the meshes, on the CPU. Furniture and equipment in front of a switch, socket or wall light are drawn see-through (`GHOST`, `GHOST_LINE`) |
| `RoomPicker.tsx` | Popup with a checkbox per room, before that PDF is made |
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
| Strip and track light lengths | One switch in the Electrical panel for the 3D labels and both PDFs. Every kind has its own colour and line (`LINEAR`). Lengths are measured in the geometry, not read from properties. A light is divided over the spaces it runs through, unless the IFC puts it in one space; then all of it counts there. "track" in the type name makes it a track light; "strip", `SL`, "cove", "rope" or "neon" a strip; if the type says neither, its name, tag and comment are read. Other thin lights over 1 m are "other linear lights". The PDFs write the length on each line, add a legend with the room's total, and get a sheet with lengths by room and by type. `~` marks a bent light without a `Length` property. |
| Room pictures PDF | Electrical panel. "Perspective PDF": a view from above and a wide view towards each wall with points, notes beside it. "Drawings PDF": Cover with quantities and checks, a key plan per floor, then per room a flat colour picture of the ceiling and every wall, heights from FFL, distances, and notes with each module's `Comments`. Curtains, pipes and loose items away from the wall are left out of the pictures. Needs `IfcSpace`s. A point belongs to the space that contains it in the IFC, else to the room around it. A popup asks which rooms to include; cover and key plans always are. The distance at a point itself runs from its centre to the nearest door or window edge. Track lights and other long fittings give their centre line and both ends; LED strips give the distance from the wall they run along. Other distances start at a real corner, or at a door or window edge where a side is open. |
| Drawers, shutters | Walk and Fly. Tap the dot (within 3.5 m; hidden when something is in front), use the button for the one you face, `E` in Walk, or double-tap the object. A shutter's dot stays at the cupboard. Open all takes everything in view, one by one; Close all (`Shift+E`) closes everything. The ◉ button hides the dots, remembered per browser. A drawer is an assembly with "drawer" in its name or type, and a part whose name or type has "front" ("18mm frontface"): that gives the direction. Everything in the assembly slides out, and so do loose objects lying fully inside its box (never coverings, pipes or boards). The card lists parts that are not `IfcSystemFurnitureElement` or handles. A shutter is a furniture part named "door" or "shutter", up to 8 cm thick, hinged on the side away from its handle. Without a handle it opens away from the cupboard boards behind it; a `Hinge` property (`Left` or `Right`, seen from the front) in any property set decides the side. Open ones are walked through. Changing mode, opening a drawing or making the PDF closes them. |
| Tilt look | Drag sideways to re-align |
| Real walk | Drag to rotate, joystick to slide the model onto the site. No gravity or collision. |
| Photo | 14–85 mm lenses, six ratios, portrait/landscape, Level, 2400 px long side |

## Coordinates

IFC is Z-up, the renderer is Y-up: IFC `(x, y, z)` is renderer `(x, z, -y)`. Distances are in metres.

## Keyboard

`0` home, `F` focus, `H` hide, `I` isolate, `Esc` deselect, `W A S D` move, `E` open or close the drawer you look at (Walk), `Space` jump (Walk) or rise (Fly), `E` rise, `Q`/`C` sink, `Backspace` undo measurement.

## Settings

| Where | Values |
|---|---|
| `ifc-utils.ts` | `SPEEDS`, `LOOK_SENS`, `PINCH_GAIN`, `DRAWING_FLIP`, `DEBUG` (set `false` in production) |
| `walk.ts` | `WALK_SPEED`, `STEP_HEIGHT`, `AIR_CONTROL`, `THROUGH_REACH`, `THROUGH_MAX`, `CLIMB`, `DIVE_SPEED` |
| `explain.ts` | `MAX_LABELS`, `MAX_PER_KIND`, `REACH`, `STEP_MS` |
| `electrical.ts` | `MAX_CARDS`, `BOARD_GAP`, `FINISH_REACH`, `SEE_GAP`, `KIND_OF` |
| `elevations.ts` | `JOG`, `ON_WALL`, `NEAR`, `DEEPEST`, `OPEN_BELOW`, `UNSEEN` |
| `linear.ts` | `TRACK`, `STRIP`, `LONG`, `BESIDE`, `LINEAR` (names, colours, dashes) |
| `elecPdf.ts` | `SCALES`, `LEFT`, `PX`, `CARD`, `COLOR` |
| `openables.ts` | `NEAR`, `REACH`, `FACING`, `MAX_DOTS`, `ONE_BY_ONE_MS`, `PULL`, `MAX_PULL`, `SWING`, `MOVE_S`, and the name patterns `DRAWER`, `SHUTTER`, `FRONT`, `FITTING` |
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

## Fast loading

- The Django `ifc` app keeps a gzip copy beside each model (`<file>.ifc.gz`) and sends that; the browser unpacks it. Made on upload, or on first open for older models. See `ifc/compressed.py`.
- The browser keeps the last download and asks the server each time whether it is still current (`ETag`). Access is checked on every open; an unchanged model is not sent again.
- `page.tsx` loads the viewer code and 3D engine while the model downloads (`warmUp`).

## Cost rates in the model

Each `IfcSpace` can hold its own rate: property set `MF_SpaceCost`, property `RatePerSqFt` (number, currency per sq.ft). The cost estimate uses, in this order: a rate typed for the zone, the rate of the space, the default rate. `WorkType` (New, Renovation, Civil structure only) is only a label. The names are `RATE_SET` and `RATE_PROP` in `stats.ts`.

Opening the dashboard from the viewer (and back) hands over the open file (`fileStore.ts`), so nothing is downloaded again. `download.ts` is the download both pages share. On a device without WebGPU the dashboard still shows areas and costs, without the 3D window.

## Backend plan (not built)

- Upload the `.ifc` file only, not the Bonsai project folder.
- Store a record per version: project, file, size, hash, uploaded by, date.
- Serve files through an authenticated endpoint, compressed.
- Add published drawings (PDF) as separate attachments if needed.