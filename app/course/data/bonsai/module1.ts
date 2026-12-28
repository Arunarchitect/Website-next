import type { LessonSource } from "../build";
import { FIG } from "./figures";

export const MODULE_1: LessonSource[] = [
  {
    slug: "client-brief-analysis",
    title: "Understanding the Client Brief",
    description: "Break a real client brief into requirements, assumptions and questions before any modelling begins.",
    body: `
## Why the brief comes first

Every project starts as a document, not a model. A client brief is the client's own account of what they need: rooms, budget, site and timeline. It is usually incomplete, sometimes contradictory, and rarely written in construction language.

Your job at this stage is translation, not modelling. You turn loose statements into a structured list that can be checked before a single wall is drawn. In the RIBA Plan of Work this belongs to Stage 0 (Strategic Definition) and Stage 1 (Preparation and Briefing){{ref:riba-plan-of-work}}. Other countries name the stages differently, but the work is the same.

## The course house

One small project runs through all 24 lessons, so every number you see later can be traced back to this brief:

> note The client's words | "We have a 12 by 18 metre plot. We want a two-storey house for the four of us, three bedrooms, one of them downstairs for my mother. It should feel open and airy. We don't want to spend too much, but the finishes should be good. We hope to move in within a year."

## What a good brief contains

- **Spatial requirements:** room list, which rooms should be next to each other, approximate areas
- **Site constraints:** boundaries, orientation, access, levels, services
- **Budget and quality expectations,** which often pull against each other
- **Regulatory context:** local building rules, setbacks, coverage, floor area ratio (FAR), height limits
- **Programme:** target dates and any phasing
- **Information requirements:** which drawings, models and schedules the client expects to receive, and in which formats

The last item is often forgotten. In ISO 19650 the client's need for information is part of the appointment, not something to be guessed at handover{{ref:iso-19650-1}}.

> tip Turn vague language into questions | "Open and airy" is not a specification. Turn it into things you can answer: ceiling height, window area compared with floor area, cross-ventilation, and views from one space to another.

## Sort every statement into one of four groups

1. **Requirement:** the client said it. "One bedroom downstairs."
2. **Constraint:** the site, the law or physics says it. "The plot is 12 × 18 m."
3. **Assumption:** you inferred it. "The downstairs bedroom needs its own bathroom with step-free access."
4. **Open question:** nobody has said it yet. "What is the budget, and does it include the compound wall and furniture?"

For the course house, "not too expensive" and "good finishes" conflict. Record both and ask the client to rank them. Do not settle the conflict yourself.

> warning Assumptions are not requirements | Label anything you infer as an assumption in the summary. If it slips in silently, the client will first notice it when it is expensive to change.

## Write the requirements summary

- Copy each explicit requirement word for word before you interpret it.
- Give each one an ID ({REQ-01}, {REQ-02}…). You will use these IDs again when you check the model.
- Compare the list with typical rooms for the building type to catch what is missing, such as storage, utility and parking{{ref:neufert}}.
- Keep it to one page and get the client's agreement before continuing.

## Exercise

1. Copy the client's words above into a table with four columns: ID, statement, group, and question to ask.
2. Aim for at least eight rows. The brief also hides requirements about privacy, ageing and time.
3. Write the three questions you would ask first, and say why those three.

## Before you move on

- Every statement in the brief appears in your table.
- Assumptions are clearly marked.
- Contradictions are listed for the client, not resolved by you.
- Someone who has not read the brief could understand your one-page summary.
`,
  },
  {
    slug: "space-requirements-functional-programming",
    title: "Space Requirements and Functional Programming",
    description: "Turn the agreed brief into a room list with target areas, adjacencies and a check against the plot.",
    body: `
## From statements to a space programme

A space programme lists every room with a target area and the conditions it must meet. It becomes the standard your model is measured against: in lesson 13 you will model these rooms as {IfcSpace} objects, and in lesson 20 you will compare planned and modelled areas.

## Net, gross and the factor between them

- **Net area** is the usable floor inside a room, measured between finished wall faces.
- **Gross area** is the whole floor plate, including walls, stairs and circulation.
- **Grossing factor** is gross divided by net. For small houses, 1.25 to 1.45 is a reasonable first estimate. It is a planning allowance, not a rule.

> warning Agree the measuring rules first | "Carpet area", "built-up area", "net internal area" and "FAR area" are defined differently by different authorities and markets. Write the definition you are using at the top of the programme.

## Programme for the course house

### Ground floor

- Living: 16 m²
- Dining: 10 m²
- Kitchen: 9 m²
- Bedroom 1 (for the grandmother): 12 m²
- Bathroom 1: 4 m²
- **Ground floor net: 51 m²**

### First floor

- Bedroom 2: 14 m²
- Bedroom 3: 12 m²
- Bathroom 2: 4 m²
- Bathroom 3: 4 m²
- Family space: 10 m²
- **First floor net: 44 m²**

The total net area is 51 + 44 = 95 m². With a factor of 1.35 the gross target is 95 × 1.35 ≈ 128 m².

## Does it fit the plot?

Try a rectangular footprint of 9.0 × 8.0 m = 72 m² on both floors, giving 144 m² gross. That is above the 128 m² target, so there is some slack for the stair and wall thickness.

- Plot area: 12 × 18 = 216 m²
- Ground coverage: 72 ÷ 216 = 33.3%
- FAR: 144 ÷ 216 = 0.67
- Space left over: 12 − 9 = 3 m across the width and 18 − 8 = 10 m along the depth

Compare these with the coverage, FAR and setback limits in your local rules **before** you draw anything. If the side setback has to be more than 1.5 m on each side, this footprint is already too wide.

## Adjacencies

List pairs of rooms as *must be next to*, *nice to be near* or *keep apart*:

- **Must:** kitchen and dining; bedroom 1 and bathroom 1
- **Nice:** living and garden; family space and stair
- **Keep apart:** bedroom 1 and the kitchen's extract; bathroom doors and the dining table

Then draw a bubble diagram. It shows connections, not sizes or shapes. If two lines in the diagram cross, the plan will probably need a corridor there.

> tip Name the rooms now | Give each room a number and a name that will not change: {G01 Living}, {G02 Dining}, {F01 Bedroom 2}. IFC keeps these apart: {IfcSpace.Name} holds the short number and {IfcSpace.LongName} the readable name.

## Exercise

1. Put the programme in a spreadsheet with columns for number, name, floor, target net area, daylight needed (yes or no), and notes.
2. Work out the gross area again with a factor of 1.25 and of 1.45. Which of them still fits 144 m²?
3. Draw one bubble diagram per floor.

> note Check your answer | 95 × 1.25 = 118.75 m² and 95 × 1.45 = 137.75 m². Both fit within 144 m², the second one with only about 6 m² to spare.

## Before you move on

- Every room has a number, a name and a target net area.
- The measuring definition is written down.
- Coverage, FAR and setbacks have been compared with the local rules.
- The client has seen the room list.
`,
  },
  {
    slug: "site-analysis",
    title: "Site Analysis: Orientation, Access and Terrain",
    description: "Record sun, wind, access, levels and services, and decide what each one means for the design.",
    body: `
## What to collect

- A measured survey with boundaries, spot levels, trees, existing structures and the survey's coordinate system
- Road width, and the position and level of the entrance
- Water, drainage, power and data connection points
- Neighbouring buildings: height, distance and overlooking windows
- Climate data: sun path, prevailing wind, rainfall and flood history
- Legal limits: setbacks, height, easements and protected trees

> warning A satellite image is not a survey | Online maps are useful for context, but not accurate enough to set out a building. Boundaries and levels come from a surveyor.

## Orientation and the sun

At solar noon the height of the sun above the horizon is:

{altitude = 90° − |latitude − declination|}

The declination is about +23.4° at the June solstice, 0° at the equinoxes and −23.4° at the December solstice. Two examples:

- **Latitude 10° N:** December noon 90 − 33.4 = 56.6°, sun to the south. June noon 90 − 13.4 = 76.6°, sun slightly to the **north**.
- **Latitude 51.5° N:** December noon 90 − 74.9 = 15.1°. June noon 90 − 28.1 = 61.9°, both to the south.

So advice such as "put the glass on the south" does not travel. Near the equator, east and west façades receive low sun that is hard to shade, while a modest roof overhang can protect the north and south sides.

> note Three kinds of north | A drawing can refer to project north, grid north or true north. Sun studies need **true** north. Lesson 6 explains the difference.

## Access and levels

Record the levels relative to one benchmark. For the course house, the plot falls 0.54 m from back to front over its 18 m depth:

- Slope = 0.54 ÷ 18 = 0.03 = 3%, or about 1 in 33

The ground floor is set 0.45 m above the ground at the entrance. That is three steps of 150 mm. For step-free access to bedroom 1, a ramp at 1 in 12 would need 0.45 × 12 = 5.4 m of length, plus landings. Find out now whether there is room for it.

## Wind, rain and drainage

- Show the prevailing wind for each season, and place openings on opposite sides of rooms to use it.
- Mark where rainwater enters and leaves the plot. The finished ground must slope **away** from the building.
- Note the highest known flood level, if there is one, and set the floor level above it.

## Turn findings into decisions

An observation is only useful if it changes something. Write each one as a pair:

1. "The road is on the west side" → the living room faces the road, with deep shading against the afternoon sun.
2. "The neighbour's window is 2 m from the boundary on the north" → bathroom windows on that side are high-level.
3. "The ground falls to the front" → rainwater drains to the front, so there is no soak-away at the back.

## Terrain in IFC

The site itself is an {IfcSite}. Its terrain surface can be the site's own geometry or a separate {IfcGeographicElement} of type {TERRAIN}{{ref:ifc43-docs}}. Keep it as light as you can. A terrain mesh with a million triangles slows down every drawing and tells the reader no more than a well-simplified one.

## Exercise

1. Work out the noon sun altitude at your own latitude for June, March and December.
2. Mark up a site plan with access, slope, sun, wind, views and services.
3. Write five observation → decision pairs.

## Before you move on

- You have a survey, or you have clearly recorded that you are working without one.
- The benchmark and the ground floor level are written down.
- You know which north the survey uses.
- Every observation leads to a decision or a question.
`,
  },
  {
    slug: "importing-cad-pdf-references",
    title: "Importing CAD and PDF References",
    description: "Bring survey drawings and PDFs into Blender as scaled underlays without polluting the IFC model.",
    body: `
## References are for tracing, not for keeping

You will often start from a surveyor's CAD file or a scanned plan. Use it as an underlay that you model over. It is not part of the building, so in most cases it should not end up in the delivered IFC.

## Choose the right route

- **DXF:** import it with a DXF importer extension for Blender. The result is editable curves.
- **DWG:** Blender cannot open DWG directly. Convert it to DXF first with your CAD program or a DWG converter.
- **PDF with vector lines:** open the page in Inkscape and save it as SVG, then import the SVG. For a quick underlay, export the page as PNG instead.
- **Scan or photo:** use PNG or JPG as a reference image. Scans are often slightly stretched, so check the scale in both directions.
- **IFC from another discipline:** do not convert it. Link the IFC file, as described in lesson 23.

## Clean the CAD file first

1. Save a copy. Never clean the original.
2. Delete title blocks, hatches, text and layers you do not need.
3. Check the drawing units. A plan drawn in millimetres that arrives as metres will be 1,000 times too big.
4. Move the drawing so that a known point, such as a grid intersection, sits near 0,0. Write down how far you moved it.

> warning Surveys with large coordinates | A survey in map coordinates may sit hundreds of kilometres from the origin. Blender stores geometry in single precision, so shapes far from the origin lose accuracy. Move the reference near the origin and record the offset. Lesson 6 shows how to keep the real position.

## Place and scale an image

1. Go to top view and add the image with **Add → Image → Reference**.
2. Measure a dimension you know on the image, for example the 9.000 m front wall.
3. Work out the factor: {known length ÷ measured length}. If the wall measures 6.340 m, the factor is 9.000 ÷ 6.340 = 1.4196.
4. Scale the image by this factor.
5. Measure a second known dimension **at right angles** to the first. If it is wrong, the scan is distorted.
6. Set the image slightly below the floor, make it semi-transparent and lock it so that you cannot select it by accident.

> tip Use the longest dimension | An error of 5 mm when you pick points on a 900 mm door is 0.56%. On a 9 m wall it is 0.06%. Always scale from the longest dimension you trust.

## What is saved where

A plain Blender image or curve that has not been given an IFC class is **not** written to the IFC file. When you reopen the IFC, it is gone. Keep the source files in a {references} folder and load them again when needed, or keep a separate {.blend} file for the underlays.

## Keep a reference log

- File name and date received
- Who sent it, and its revision
- Units and coordinate system
- The offset, rotation and scale you applied
- Its status: for tracing, for information, or replaced

## Exercise

1. Take any plan in PDF, convert it to PNG and scale it as described.
2. Check three dimensions and write down the difference in millimetres.
3. Create the reference log with your first entry.

## Before you move on

- The underlay is correct in both directions, within a tolerance you have written down.
- It is near the origin, and the offset is recorded.
- It is locked and cannot be selected by mistake.
`,
  },
  {
    slug: "setting-up-bonsaibim-project",
    title: "Setting Up the Bonsai Project",
    description: "Install Blender and Bonsai, create a new IFC project and learn how saving works.",
    body: `
## What Bonsai is

Bonsai is a free, open source add-on that turns Blender into a native IFC authoring tool. It was called **BlenderBIM** until version 0.8.0, so older tutorials use that name. "Native" matters: Bonsai does not keep its own file and export IFC at the end. The IFC file **is** the project.

## Check the versions first

Each Bonsai release supports particular Blender versions, so check both before you install. At the time of writing (December 2026):

- **Bonsai 0.9.0,** released on 20 October 2026, is the newest version{{ref:bonsai-090}}.
- **Bonsai 0.8.5** has two builds: one for Blender 5.1 and newer, and one for Blender 4.2 LTS up to the versions before 5.1.
- The extension page lists the compatible Blender versions for every release{{ref:bonsai-extension}}. Trust that page over any tutorial, including this one.

> tip Stay on one version per project | Do not upgrade in the week of a deadline. Write the Blender and Bonsai versions in the project notes, and upgrade on a copy of the file first.

## Install

1. Download Blender from blender.org. On Windows without administrator rights, use the portable ZIP version.
2. In Blender, open **Edit → Preferences → Get Extensions** and choose **Allow Online Access**.
3. Search for *Bonsai* and install it. You can also download it from the project site{{ref:bonsai-site}}.
4. Check the **File** menu. It should now show an option to open an IFC project.

If something fails, try a clean Blender installation without other add-ons. That solves many installation problems{{ref:bonsai-troubleshooting}}.

## Find your way around

Bonsai groups its tools in tabs in the Properties editor{{ref:bonsai-tabs}}. You will use these most:

- **Project Overview:** project information, spatial structure, georeferencing, classifications
- **Object Information:** class, attributes, property sets and quantities of the selected element
- **Geometry and Materials:** shape, parametric geometry, materials
- **Drawings and Documents:** drawings, sheets, schedules
- **Costing and Scheduling:** quantity take-off and cost schedules
- **Quality and Coordination:** checks, clash detection, BCF

Names and positions change a little between versions. If you cannot find a panel, look for its function in these tabs.

## Create the course project

1. Choose **File → New IFC Project** and pick a metric project.
2. Save it at once as {course-house.ifc} in its own folder.
3. In **Project Overview**, give the project, site and building proper names instead of {My Project}.
4. Check the length unit. Millimetres are usual for architectural drawings; metres are also fine. Decide once.

## Which IFC version?

- **IFC4** is the safe default today. It supports georeferencing and most software can read it.
- **IFC4X3** is the current ISO version{{ref:iso-16739}}. Its main additions are for roads, railways and bridges. Use it when the receiver asks for it.
- **IFC2X3** is old, but still required by some receivers. It has no standard way to store a map conversion.

Ask the people who will receive the model **before** you start. Changing the version later is possible, but needs careful checking.

> warning Save the IFC, not only the .blend | A {.blend} file may look like your project, but the information you deliver lives in the {.ifc}. Bonsai's own advice is to open and save IFC files{{ref:bonsai-troubleshooting}}. Press **Ctrl + S** often, and keep dated copies.

## Folder structure

- {course-house/course-house.ifc}: the model
- {course-house/references/}: surveys and PDFs
- {course-house/drawings/}, {sheets/}, {schedules/}: created when you make drawings
- {course-house/issued/}: a frozen copy of everything you send out

## Exercise

1. Install both programs and write down the versions.
2. Create, name and save the course project.
3. Close Blender, open the IFC again and check that the names are still there.
4. Open the {.ifc} in a text editor and find the line with {IFCPROJECT}.

## Before you move on

- The project opens from the IFC file alone.
- Names, units and schema version are correct.
- You have a backup habit: dated copies or version control.
`,
  },
  {
    slug: "coordinate-system-project-origin",
    title: "Coordinate System and Project Origin",
    description: "Choose a local origin, understand the three norths and record the real-world position in IFC.",
    body: `
## Two coordinate systems, one building

A building is modelled in **local engineering coordinates**: small numbers measured from a point on or near the site. The map uses **map coordinates**: eastings and northings that are often in the hundreds of thousands or millions of metres. Georeferencing is the record that links the two.

![Local axes of the building rotated by an angle from the map grid, with the project origin placed at an easting and northing](${FIG.georef} "The model keeps its own simple axes. The map conversion says where the origin lies and how far the axes are turned.")

## Choose the project origin

- Use a point that can be found again on site: a grid intersection, a boundary corner or a survey mark.
- Keep the building close to it, ideally in the positive quadrant.
- Agree on it with every discipline before anyone starts modelling.
- For the course house, the origin is grid intersection **A/1**, and Z = 0.000 is the finished ground floor level.

Never move the origin after models have been exchanged. Every discipline would have to correct its work.

## Three norths

- **Project north** is the +Y direction of the model. You choose it so that walls line up with the screen and the paper.
- **Grid north** is the +Y direction of the map projection.
- **True north** points to the geographic North Pole. It differs from grid north by a small angle that changes with location.

Rotate the *record*, not the *geometry*. In IFC, true north is stored for reference, for example for sun studies. The turn between project north and grid north belongs in the map conversion{{ref:bonsai-georef}}.

## What IFC stores

Since IFC4, two entities hold the georeference:

- {IfcProjectedCRS}: which map system is used, given as an EPSG code. Kerala, for example, lies in UTM zone 43N, which is {EPSG:32643}{{ref:epsg-32643}}.
- {IfcMapConversion}: {Eastings}, {Northings}, {OrthogonalHeight}, {XAxisAbscissa}, {XAxisOrdinate} and {Scale}.

The two X-axis values describe the direction of the model's X axis on the map: the cosine and the sine of the angle from grid east, measured anticlockwise. The default (1, 0) means no rotation.

### A worked example

The origin is at E 500.000, N 800.000 (shortened numbers), and the building is turned 30° anticlockwise. The abscissa is cos 30° = 0.8660 and the ordinate is sin 30° = 0.5000. Where is the model point (9.000, 0.000)?

- E = 500 + 9 × 0.8660 − 0 × 0.5000 = **507.794**
- N = 800 + 9 × 0.5000 + 0 × 0.8660 = **804.500**

> warning Large numbers do not mean georeferenced | Coordinates in the millions without a named coordinate system are just large numbers. The EPSG code is the minimum needed for a georeferenced model.

## In Bonsai

1. Open the **IFC Georeferencing** panel.
2. Add the coordinate reference system and enter the EPSG code from the survey.
3. Enter the map conversion values **supplied by the surveyor**.
4. Use the panel's conversion tool to turn a local point into map coordinates, and compare the result with a point on the survey.

When you open a file with very large coordinates, Bonsai shifts it temporarily so that Blender can display it. This *Blender offset* affects only your session. It is not a georeference{{ref:bonsai-georef}}.

## How big can a site be?

A single map conversion is considered good enough for sites up to about 1 km across, which covers normal building projects. For roads, railways and very large sites, ask a surveyor how to divide the work.

## Exercise

1. Find the EPSG code of the projected system used where you live.
2. Repeat the worked example for the point (0.000, 8.000).
3. Enter invented values in a **copy** of your project and test the conversion.

> note Check your answer | E = 500 − 8 × 0.5 = 496.000 and N = 800 + 8 × 0.8660 = 806.928.

## Before you move on

- The origin is described in words, not only in numbers.
- Z = 0 is defined, and its height above the survey datum is recorded.
- The EPSG code and conversion values come from the surveyor, or are marked as missing.
- At least one known point has been checked.
`,
  },
  {
    slug: "storeys-grids-project-organization",
    title: "Storeys, Grids and Project Organization",
    description: "Build the spatial structure, set the levels and draw the grid that everyone will share.",
    body: `
## The spatial structure

IFC places every element in a tree:

![Tree showing Project, Site, Building, two storeys, and the spaces and elements below them](${FIG.tree} "Solid lines are decomposition (a part of). Dashed lines are containment (located in).")

- **Decomposition** ({IfcRelAggregates}) links project, site, building, storeys and spaces.
- **Containment** ({IfcRelContainedInSpatialStructure}) places walls, slabs, doors and other elements in **one** storey.

An element has exactly one container. If a wall runs through two storeys, it is contained in the storey where it starts and can also be *referenced* in the other{{ref:ifc43-docs}}.

## Levels for the course house

- Ground at the entrance: −0.450
- **Ground Floor,** finished floor level (FFL): ±0.000
- **First Floor,** FFL: +3.150
- **Roof,** top of the structural slab: +6.250

The floor finish is 50 mm and the structural slab is 150 mm thick. So the first-floor slab has its top at 3.150 − 0.050 = +3.100 and its underside at +2.950. The clear height on the ground floor is 2.950 m before any ceiling.

![Section through the floor showing finished floor level, structural level, slab and clear height](${FIG.levels} "The arithmetic behind the levels. FFL is what people walk on; SSL is what the structural engineer sets out.")

> warning One storey per real floor | Do not add storeys for lintel level, sill level, false ceiling or terrace parapet. They break schedules, plans and other people's models. Use dimensions, reference lines or groups for those levels.

## Set up the storeys in Bonsai

1. Open **Project Overview → Spatial Decomposition**.
2. Rename the default storey to {Ground Floor} and set its elevation to 0.
3. Add {First Floor} at 3.150 and {Roof} at 6.250.
4. Set the storey you are working on as the default container, so that new elements go to the right place.

Check your unit: 3.150 m is typed as 3150 in a millimetre project.

## Grids

A grid gives everyone the same reference lines. Letters usually run in one direction and numbers in the other. The letters I and O are often skipped because they look like 1 and 0.

For the course house, with 200 mm external walls and grid lines on the wall centres:

- A = 0.000, B = 4.400, C = 8.800
- 1 = 0.000, 2 = 3.900, 3 = 7.800

The outside dimensions are then 8.800 + 0.200 = **9.000 m** and 7.800 + 0.200 = **8.000 m**, which matches the footprint from lesson 2.

In IFC a grid is one {IfcGrid} with several {IfcGridAxis} lines. Lock it once it has been agreed.

## Names that survive

- Use the same storey names in every discipline. "First Floor", "1st floor" and "L01" are three different storeys to a computer.
- Number types rather than instances: {W-EXT-200}, {W-INT-100}, {D-01}, {W-01}.
- Remember that "first floor" means the ground level in some countries. A code such as {L00}, {L01} avoids the confusion.

## Zones, systems and groups

The spatial tree answers "where is it?" and nothing else. For other questions use:

- {IfcZone}: which rooms belong together, for example a flat or a fire compartment
- {IfcSystem}: which elements work together, for example a water supply
- {IfcGroup}: any other collection

## Exercise

1. Create the three storeys with the levels above.
2. Draw the grid and measure A to C and 1 to 3.
3. Place one test object on each storey, save, reopen, and check its container.

## Before you move on

- The storey elevations match the level table.
- The grid measures 8.800 × 7.800 m.
- There are no extra "helper" storeys.
- The names are written down and shared with the team.
`,
  },
];
