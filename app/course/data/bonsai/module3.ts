import type { LessonSource } from "../build";
import { FIG } from "./figures";

export const MODULE_3: LessonSource[] = [
  {
    slug: "floor-plans",
    title: "Floor Plans",
    description: "Generate plans from the model, control what is cut and shown, and annotate them.",
    body: `
## A plan is a section

A floor plan is a horizontal cut, seen from above. The usual cut height is about 1.0 to 1.5 m above the floor, high enough to pass through the windows. Everything that is cut gets a heavy line, everything below a lighter one, and important things above the cut a dashed line.

For the course house, cut at **1.2 m**. The living room windows (sill 0.9 m, head 2.1 m) are cut. The bathroom windows have their sill at 1.5 m, so the plane passes below them. Show them with a dashed line, or raise the cut locally so that they appear in the plan.

## How Bonsai makes drawings

![Flow from IFC model through camera and drawing to SVG, sheet and PDF](${FIG.drawings} "Each drawing is generated from the model, so it can be regenerated after every change.")

1. A **drawing** is an IFC annotation with a camera. The camera says where to look and how deep.
2. Bonsai generates an **SVG** file from the model. The line weights and hatches come from a CSS style sheet.
3. Drawings are placed on **sheets** with a title block and exported to PDF (lesson 22).

The drawing settings are stored in the IFC file, in a property set called {EPset_Drawing} on the camera. It includes the scale and the filters for what to include or exclude{{ref:bonsai-2d}}.

> warning Do not edit the generated SVG | The next time you create the drawing, your changes are overwritten. Change the model, the annotation or the style sheet instead.

## Create the ground-floor plan

1. Open **Drawings and Documents → Drawings**.
2. Add a drawing with the target view *plan* and choose the Ground Floor.
3. Open the drawing. You now look through its camera.
4. Set the scale to **1:50** and adjust the frame to cover the building with space for dimensions.
5. Check the cut height.
6. Create the drawing and open the SVG.

## Pick a scale that fits the paper

- The house is 9.0 m wide. At 1:50 it is 180 mm on paper; at 1:100 it is 90 mm.
- Its depth of 8.0 m is 160 mm at 1:50.
- An A3 sheet is 420 × 297 mm. One plan at 1:50 fits with dimensions and a title block; two next to each other are tight.

## Dimensions

Dimension in strings, from detail to overall:

1. **Nearest to the building:** openings and wall pieces
2. **Next:** grid lines
3. **Outside:** overall size

Each string must add up. On the front, A–B is 4.400 and B–C is 4.400, which gives 8.800 from grid to grid and 9.000 overall. Never type a dimension by hand to "correct" it. A dimension that is wrong shows a model that is wrong.

## Annotation

- Room number, name and area, taken from the {IfcSpace} data
- Door and window marks, taken from the types
- Levels: FFL ±0.000
- Section and elevation markers
- North arrow, with a note on which north it shows
- Stair direction arrow with "UP" and the number of risers

> tip Tags that read the model | Text can show the value of a property instead of typed text. When a room is renamed, the plan updates at the next regeneration.

## Exercise

1. Create both floor plans at 1:50.
2. Add the three dimension strings on two sides.
3. Tag all rooms, doors and windows.
4. Move a wall in the model, create the drawing again, and check that the area and dimensions have changed.

## Before you move on

- Cut elements are clearly heavier than elements seen below.
- All dimension strings add up.
- No room or door is without a tag.
- The plan can be read when it is printed in black and white.
`,
  },
  {
    slug: "elevations",
    title: "Elevations",
    description: "Set up the four elevations, show levels and materials, and use line weight for depth.",
    body: `
## What an elevation shows

An elevation is a straight, flat view of one side of the building, without perspective. It shows height, proportion, openings, materials and the relation to the ground.

## Name them clearly

An elevation is named after the direction it **faces**. The north elevation is the side that faces north, so you see it when you stand north of the building and look south.

"Front elevation" is friendlier for clients, but unclear on a corner plot. Use both: *West elevation (road side)*. If project north and true north differ a lot, say which one the names use.

## Create the four elevations

1. In **Drawings and Documents → Drawings**, add a drawing with the target view *elevation*.
2. Choose the direction. Repeat for all four sides.
3. Place the camera **outside** everything you want to see, including steps and roof overhangs.
4. Set the depth so that it ends behind the façade. Otherwise you may see windows of the opposite side.
5. Set the scale to 1:100, or 1:50 to match the plans.
6. Generate and check.

> warning An empty elevation | If the drawing is empty, the camera is often inside the building, looks the wrong way, or has too little depth. Check it in the 3D view first.

## Levels

Mark the levels at the side of the drawing. For the course house:

- Ground: −0.450
- Ground floor FFL: ±0.000
- Window head: +2.100
- First floor FFL: +3.150
- Roof slab, top: +6.250
- Top of parapet: +7.250, if the parapet is 1.0 m above the roof slab

The total height above ground is 7.250 + 0.450 = **7.700 m**. Compare this with the height limit, and check how your authority measures height.

## Depth with line weight

An elevation has no perspective, so depth must come from the drawing:

1. **Heaviest:** the ground line
2. **Heavy:** the outline of the building
3. **Medium:** edges where the façade steps forward or back
4. **Light:** windows, joints and textures

Shadows help too. The usual convention is light from the top left at 45°, so the length of a shadow equals the depth of the projection.

## Materials

- Use a light hatch that suggests the material: horizontal lines for boards, a grid for tiles.
- Add a written note with a leader: *Cement plaster, painted, off-white*.
- Use a key if the same materials appear on several drawings.

Hatches are defined in the drawing's style sheet and pattern file, not drawn by hand{{ref:bonsai-2d}}.

## Check against the plan

- The number and order of the windows match the plan, seen from the correct side.
- Window heads line up at +2.100.
- Rainwater pipes, vents and air-conditioning units are shown. They will be built, and the client will see them.

## Exercise

1. Create four elevations.
2. Add the level marks to each.
3. Add material notes to the west elevation.
4. Put the plan below the elevation and draw lines down from the windows. Do they meet?

## Before you move on

- Each elevation has the correct name and direction.
- The levels match the level table from lesson 7.
- The outline and the ground line can be seen from arm's length.
- Nothing from the opposite side shows through.
`,
  },
  {
    slug: "sections",
    title: "Sections",
    description: "Choose section lines that explain the building, then show levels, construction and headroom.",
    body: `
## Choose the line, not the wall

A section is a vertical cut. A good one answers questions that the plans cannot: How high is it? How do the floors meet the walls? Does the stair work?

For the course house, make two:

- **Section A–A** through the stair and a bathroom: headroom, landings, falls to the drain
- **Section B–B** at right angles, through the living room window and the front steps: sill, lintel, plinth, ground

Do not cut along a wall or through a column. The drawing would be a large black area that explains nothing.

> tip Stepped sections | If one straight line cannot pass through everything, some drawing standards let the line step sideways. In Bonsai it is simpler to make a second section.

## Create a section

1. Open the ground-floor plan.
2. Place the 3D cursor on the section line.
3. Add a drawing with the target view *section* and choose the viewing direction.
4. Set the width of the frame and the depth of the view.
5. Set the scale to 1:50.
6. Generate, then check that the section marker appears on the plan and points in the right direction.

## Show three things

1. **Cut elements:** the heaviest lines, with a hatch for each material
2. **Elements beyond:** thin lines, such as doors and stairs behind the cut
3. **Hidden or overhead elements:** dashed, and only if they matter

## Vertical dimensions

Use two strings next to each other:

- **Floor to floor:** 3.150
- **Parts:** finish 0.050 + slab 0.150 + clear height 2.950 = 3.150

The parts must equal the total. If they do not, the model has a level error, and the section has just found it for you.

## Things that sections reveal

- **Stair headroom:** measure from the step edges to the underside of the slab edge.
- **Thresholds:** finished levels at the bathroom, balcony and main door. Water must not run into the house.
- **Beams:** 400 mm deep below a slab whose underside is at +2.950. If the depth includes the 150 mm slab, the beam ends at +2.700. A window head at +2.100 is safe. A 2.700 m sliding door is not.
- **Foundations:** shown as agreed with the engineer, and marked if they are only indicative

## From section to detail

At 1:50 you see that a wall and a roof meet. At 1:10 or 1:5 you see how the waterproofing turns up. Mark these places with a detail bubble. Many details are easier to draw as 2D linework over the model's cut than to model fully in 3D. Say so in your information plan.

## Exercise

1. Create both sections.
2. Dimension floor to floor, and the parts.
3. Measure the headroom at the most critical step.
4. Mark three places that need a detail drawing.

## Before you move on

- The markers on the plan agree with the sections.
- Vertical dimensions add up to 3.150.
- Every material that is cut has a hatch.
- The ground line shows the real slope and the plinth.
`,
  },
  {
    slug: "3d-views-and-perspectives",
    title: "3D Views and Perspectives",
    description: "Set up honest, useful 3D images: axonometric views, eye-level perspectives and renders.",
    body: `
## Choose the kind of view

- **Axonometric (orthographic):** parallel lines stay parallel and sizes can be compared. Best for explaining how something is put together.
- **Perspective:** shows what a person would see. Best for clients.
- **Sectional perspective:** a cut with depth. Good for explaining how spaces relate.

## Set up the camera

Blender's camera can be perspective or orthographic{{ref:blender-camera}}.

### Eye-level perspective

1. Place the camera at **1.6 m** above the finished floor or the ground.
2. Keep it level: a rotation of exactly 90° around X, with no tilt. Vertical lines then stay vertical.
3. If the building does not fit, use **vertical shift** in the lens settings instead of tilting the camera.
4. Use a focal length of about 24 to 35 mm for interiors and 35 to 50 mm for exteriors, on a full-frame sensor of 36 mm.

> warning Wide lenses flatter | An 18 mm lens makes a 12 m² bedroom look like a hall. If the client decides on the basis of the image, use a moderate lens and state the room area.

### True isometric

Use an orthographic camera with a rotation of **54.736°** around X and **45°** around Z. All three axes are then shortened equally.

## Light

- Set the sun from your real location, date and time. Blender has a *Sun Position* extension for this.
- Use true north from lesson 6, not project north.
- Show honest conditions. If the living room only gets evening sun, do not render it at noon with sun on the floor.

For the west-facing living room, make two images: one at 9:00 and one at 16:30. The second shows whether the shading works.

## Materials for images

Appearance is stored separately from the building material (lesson 14). Give the *style* a realistic colour, roughness and transparency. Keep textures at real size: a 600 mm tile must measure 600 mm.

For early design stages, use a plain white or clay model. Finished-looking images invite comments on cushions instead of the plan.

## Render engines

- **EEVEE:** fast, good for drafts and animation
- **Cycles:** slower and physically based, good for final images

Test at 25% size with few samples. Raise the quality only when the composition is right.

## Keep the model clean

People, trees, cars and cushions belong in the picture, not in the IFC. Leave them as plain Blender objects without an IFC class, or keep them in a separate scene file. A linked tree with a million faces can make the building model unusable.

## A 3D view as a drawing

Bonsai can also create a line drawing from a 3D camera and place it on a sheet with the plans. It uses the same style as the rest of the set.

## Exercise

1. Make one isometric view of the whole house with the roof hidden.
2. Make one eye-level view from the road and one from the living room.
3. Render the living room at two times of day.
4. Write a caption for each image: location, date, time, lens.

## Before you move on

- Vertical lines are vertical.
- The camera height is realistic.
- The sun comes from the right direction.
- No decoration has been written to the IFC file.
`,
  },
  {
    slug: "room-door-window-area-schedules",
    title: "Room, Door, Window and Area Schedules",
    description: "Read schedules straight from the model and use them to find mistakes.",
    body: `
## A schedule is a question

A schedule is a list that the model answers: "Show me all doors with their type, size, fire rating and room." You do not type it. If a value is wrong, correct the **model** and make the schedule again.

## The four schedules

- **Rooms:** number, name, storey, planned area, net area, difference, floor finish, wall finish
- **Doors:** mark, type, width, height, material, fire rating, handing, storey, quantity
- **Windows:** mark, type, width, height, sill height, glazing, U-value, storey, quantity
- **Areas:** net and gross area per storey and for the building

## Where each column comes from

- Mark → type {Name}
- Width and height → {OverallWidth}, {OverallHeight}
- Fire rating → {Pset_DoorCommon.FireRating}
- Storey → the container of the element
- Net area → {Qto_SpaceBaseQuantities.NetFloorArea}
- Planned area → {Pset_SpaceCommon.NetPlannedArea}

Write this list **before** you export. If a column has no source, either the model needs a new property or the column should go.

## Export from Bonsai

1. Calculate the quantities first (lesson 21), or the area columns will be empty.
2. Open the spreadsheet import/export tool (IfcCSV).
3. Set the filter to the class, for example {IfcDoor}.
4. Add the attributes and properties as columns.
5. Export to CSV, ODS or XLSX.

IfcCSV can also **import** a changed spreadsheet back into the IFC, matched by GlobalId{{ref:ifcopenshell}}. This is quick for filling in 60 fire ratings.

> warning Protect the GlobalId | If someone sorts only part of the table or deletes the GlobalId column, the import writes values to the wrong elements. Keep a copy of the IFC, and check three rows after every import.

## Two kinds of schedule

- **By instance:** one line for each door. For installation, room by room.
- **By type:** one line for each type, with a count. For ordering.

The course house, as an example, has {D-01} × 1, {D-02} × 3 and {D-03} × 3. That is 7 doors for three bedrooms and three bathrooms plus the main entrance. If the instance list has 8 lines, find out why.

## Place schedules on sheets

A spreadsheet in ODS format can be added to **Drawings and Documents → Schedules**. Bonsai turns it into an SVG table that can be placed on a sheet. Set column widths and fonts in the spreadsheet.

## Use schedules to check the model

- **Sort by size:** a door of 899.7 mm was scaled by hand.
- **Look for blanks:** missing data stands out in a table.
- **Compare totals:** the net areas should add up close to the 95 m² of the programme.
- **Look for a count of one:** a type used once may be a duplicate with a slightly different name.

## Exercise

1. Write the source of every column for the door schedule.
2. Export the rooms with planned and net area, and add a difference column.
3. Fill in the fire ratings in the spreadsheet and import them into a copy of the model.
4. Make one schedule by type and one by instance, and compare the counts.

## Before you move on

- Every column has a source in the model.
- The counts agree between the plan, the schedule and the model.
- There are no blank cells without an explanation.
- The schedule was made from the same model version as the drawings.
`,
  },
  {
    slug: "quantity-takeoffs-boq-basics",
    title: "Quantity Take-offs and BOQ Basics",
    description: "Extract quantities, understand the measurement rules and build a small, traceable bill.",
    body: `
## Three different things

- **Quantity take-off (QTO):** how much there is, for example 20.85 m² of wall
- **Bill of quantities (BOQ):** a list of work items with descriptions, units and quantities
- **Estimate:** the BOQ with rates and totals

The model gives you the first. The second needs measurement rules and knowledge. The third needs prices.

## Calculate quantities in Bonsai

1. Open the **Costing and Scheduling** tab.
2. Run **Perform Quantity Take-off**, for all elements or a selection. The values are written into the standard quantity sets of each class{{ref:bonsai-qto}}.
3. Select a wall and look at {Qto_WallBaseQuantities}.
4. Check a few by hand.

> warning Quantities do not update by themselves | They are stored values. After you change the model, run the take-off again before you export anything.

## Check with the wall from lesson 12

- Length 9.000, height 2.950, width 0.200
- {GrossSideArea}: 26.55 m²; {NetSideArea}: 20.85 m²
- {GrossVolume}: 26.55 × 0.200 = 5.31 m³; {NetVolume}: 4.17 m³

If the tool gives the same numbers for this test wall, you can trust the method. If not, look at the joints: mitred corners and overlaps change the length.

## Net from the model, measured by the rules

A measurement standard defines what you may deduct. In India, for example, IS 1200 sets rules for each trade, including how openings are deducted{{ref:is-1200}}. Other countries have their own standards. So the measured quantity can differ from the exact net quantity in the model.

An example with an **invented** rule: "Do not deduct openings of 0.5 m² or less."

- The bathroom window of 0.6 × 0.6 m = 0.36 m² is **not** deducted.
- The living room window of 1.5 × 1.2 m = 1.80 m² is deducted.

Read the real rule in the standard that your contract names.

## What the model does not know

- Waste and cutting: add a percentage and show it separately
- Formwork, scaffolding, temporary works
- Mortar, adhesive and fixings
- Reinforcement, unless it has been modelled
- Labour and plant

## Write a BOQ line that can be traced

1. **Item:** 2.03
2. **Description:** Masonry in external walls, 170 mm thick, in cement mortar, ground floor
3. **Unit:** m³
4. **Quantity:** net area × 0.170
5. **Source:** {IfcWall}, type {W-EXT-200}, storey Ground Floor, {NetSideArea}

For the example wall: 20.85 × 0.170 = **3.54 m³** of masonry. The plaster is measured separately: 20.85 m² on each side.

Note that the masonry is not 4.17 m³. That volume includes the plaster layers. This is a common and expensive mistake.

> tip Keep rates outside the quantities | Store the quantity, the rate and the waste factor in separate columns. When the design changes you replace one column, and nobody has to guess what was included.

## Cost schedules in IFC

IFC has classes for this: {IfcCostSchedule} and {IfcCostItem}. In Bonsai a cost item can be linked to model elements, so its quantity follows the model. Start with a spreadsheet, and move to cost schedules when the method is stable.

## Exercise

1. Run the take-off and check three elements by hand.
2. Write five BOQ lines: masonry, plaster, floor concrete, floor tiles, doors.
3. For each line, write its source filter.
4. Make the living room 300 mm longer, repeat, and list what changed.

## Before you move on

- The take-off was run after the last change to the model.
- At least three quantities were checked by hand.
- The measurement standard is named in the BOQ.
- Every line shows its unit and its source.
`,
  },
  {
    slug: "sheet-creation-and-annotations",
    title: "Sheet Creation and Annotations",
    description: "Lay out drawings on sheets, complete the title block and check the set before issue.",
    body: `
## From drawing to sheet

A **drawing** is one view at one scale. A **sheet** is the page you issue: one or more drawings with a title block, notes and a revision. Keep them apart, so that a drawing can be regenerated without touching the layout.

## Plan the set first

For the course house, on A3:

- {A-000} Cover sheet with drawing list and location
- {A-100} Site plan, 1:200
- {A-101} Ground-floor plan, 1:50
- {A-102} First-floor plan, 1:50
- {A-103} Roof plan, 1:100
- {A-201} Elevations west and north, 1:100
- {A-202} Elevations east and south, 1:100
- {A-301} Sections A–A and B–B, 1:100
- {A-601} Door, window and room schedules

Leave gaps in the numbers. A new plan can then be {A-104} without renumbering everything.

## Create a sheet in Bonsai

1. Open **Drawings and Documents → Sheets**.
2. Add a sheet and choose a title block for your paper size.
3. Enter the number and the name.
4. Add drawings, schedules and references to the sheet.
5. Open the layout, which is an SVG file, and arrange the drawings in Inkscape.
6. Create the sheet and convert it to PDF.

The layout holds *links* to the drawings. When you regenerate a drawing and create the sheet again, the content updates and the positions stay.

> tip Make your own title block once | The title block is an SVG template with placeholders for the sheet number, name, revision and project data. Adapt it once, save it with your project template and never fill it in by hand again.

## The title block

ISO 7200 lists the data fields for title blocks{{ref:iso-7200}}. In practice, include:

- Project name, address and client
- Sheet title and number
- Scale and paper size: *1:50 @ A3*
- Revision, date, and the reason for issue
- Drawn by, checked by, approved by
- Status: *preliminary*, *for approval*, *for construction*
- North arrow and a scale bar on plans

> warning Always add a scale bar | A PDF printed as "fit to page" is no longer at 1:50. A scale bar shrinks with the drawing and is still correct. A written scale is not.

## Text sizes on paper

Choose text by its size on **paper**, not in the model:

- Room names and drawing titles: 3.5 to 5 mm
- Dimensions and notes: 2.5 mm
- Nothing below 1.8 mm

At 1:50, text of 2.5 mm on paper is 2.5 × 50 = 125 mm high in the model.

## Annotation that helps

- Write notes that say **what**, not **how good**: "Vitrified tile 600 × 600", not "best quality tile".
- Say each thing once. A size given in two places will soon be different in one of them.
- Align leaders and keep them from crossing.
- Refer to the schedule for details: "D-02, see A-601".

## Check the sheet like a stranger

1. Print it at real size, in black and white.
2. Measure one dimension with a ruler. 9.0 m at 1:50 must be 180 mm.
3. Follow every section marker to its sheet.
4. Read all the text once, from the bottom up.
5. Ask someone who does not know the project to find the size of the kitchen window.

## Exercise

1. Create sheets {A-101}, {A-201} and {A-601}.
2. Adapt the title block with your own data.
3. Export to PDF and carry out the five checks.

## Before you move on

- All sheets have a unique number and the same title block.
- The scale is correct on paper.
- References between drawings lead to the right place.
- The drawing list matches the sheets.
`,
  },
  {
    slug: "ifc-export-and-openbim-deliverables",
    title: "IFC Export and openBIM Deliverables",
    description: "Prepare a clean IFC file, link other disciplines and deliver exactly what was agreed.",
    body: `
## In Bonsai there is no export step

Other programs translate their own format into IFC. Bonsai works in IFC directly, so the file you save is the file you deliver. "Export" therefore means **preparing a clean copy for a purpose**.

## Start from the requirement

Before you send anything, look up what was asked for:

- Which IFC version and which model view?
- Which information, at which stage? Ideally as an IDS file{{ref:ids}}
- Which file names, and where to?
- For which purpose: coordination, quantities, approval, handover?

ISO 19650 calls these the *exchange information requirements*{{ref:iso-19650-2}}. If nobody has written them, write a short list yourself and ask for agreement.

## Model view definitions

A model view definition (MVD) is a subset of IFC for a purpose:

- **Reference View:** to look at, coordinate and measure. The receiver does not edit it. This is the usual choice.
- **Design Transfer View:** to continue working on the elements in another program. Even with this, do not expect every parameter to survive.
- **Coordination View 2.0:** the common one for IFC2X3

> note "Our software cannot edit your IFC walls" | That is usually by design. Each discipline owns its own model. Others refer to it and send comments, rather than changing it.

## Prepare the copy

1. Save the project and create a copy in {issued/}, with the date.
2. Remove test objects, unused types and old alternatives.
3. Check for {IfcBuildingElementProxy} and for elements without a storey.
4. Run the quantity take-off again.
5. Validate the file and run the IDS (lesson 15).
6. Open the copy in a **different** viewer. This finds more problems than any other step.

IfcPatch, a part of IfcOpenShell, has ready-made recipes for common clean-up jobs, such as extracting some elements or shifting coordinates{{ref:ifcopenshell}}.

## Work with other disciplines

Combine models by **linking**, not merging. Link the structural and services models into your session as references. Each keeps its owner, and you can replace it with the next version.

Check these before you look for clashes:

- Do the grids and levels line up?
- Do all files have the same origin and georeference?
- Are the storey names identical?
- Is it the latest version?

If two models are displaced, **do not move one of them by eye**. Find out which file does not use the agreed origin.

## File names

A name should answer: which project, who made it, which part, what kind, which number. For example:

{CH01-MFK-ZZ-ZZ-M3-A-0001.ifc}

Here the parts are the project, originator, volume, level, type (3D model), role (architect) and number. This follows a pattern used with ISO 19650 in the UK. Use what your project's information standard prescribes. Leave the revision and the status out of the name if your document system records them.

## A typical delivery

- IFC model, architecture
- PDF drawings, combined and as single sheets
- Schedules as PDF and as a spreadsheet
- BCF file with open issues
- IDS report or checklist
- A short cover note: what is included, what has changed, what is not finished

> warning Say what the model is for | A model issued for coordination may be missing half the finishes. Write the permitted use in the cover note, so that nobody orders tiles from it.

## Exercise

1. Write a one-page information requirement for the course house.
2. Prepare the issue copy and validate it.
3. Open it in another viewer. Compare the number of storeys, doors and spaces.
4. Write the cover note in ten lines.

## Before you move on

- The file opens in a second program and looks the same.
- The origin and storeys agree with the other disciplines.
- The names follow the agreed pattern.
- The purpose and the limits of the model are written down.
`,
  },
  {
    slug: "model-revisions-and-final-submission",
    title: "Model Revisions and Final Submission",
    description: "Manage changes so that everyone knows what is current, then close the project properly.",
    body: `
## Changes are normal, surprises are not

A good revision process answers four questions at any time: What is the latest version? What changed? Why? Who agreed?

## The four states of information

ISO 19650 describes a **common data environment** (CDE) in which information moves through states{{ref:iso-19650-1}}:

1. **Work in progress:** only your team can see it.
2. **Shared:** others may use it for coordination.
3. **Published:** approved for a purpose, such as construction.
4. **Archive:** a record of everything that was shared or published.

For a small project, four folders with clear rules are enough. The important rule is this: a file that has been shared is never changed. You make a new revision.

## Revision codes

Many UK projects use {P01}, {P02}… for preliminary revisions and {C01}, {C02}… for contractual ones. Other places use A, B, C. Any system works if:

- The code goes up with **every** issue, however small the change.
- The drawing shows the code, the date and a description.
- The same code is never used twice.

Write what changed: "P03: kitchen window W-01 moved 300 mm east; door D-02 on the first floor now opens inwards". "General update" helps nobody.

## Mark changes on drawings

Draw a revision cloud around each change with a small triangle showing the revision. Remove the clouds of the previous revision at the next issue, but keep the text in the revision table.

## Compare two models

**IfcDiff** compares two IFC files and lists the elements that were added, deleted or changed{{ref:ifcopenshell}}. It uses the GlobalId, so it only works well if you *edit* elements. If you delete a wall and draw it again, it is reported as one deletion and one addition.

An IFC file is text, so it can also be kept in a version control system such as Git. This gives you a complete history with a comment for each step. Make small commits with clear messages, and let only one person edit the file at a time.

> warning Merging IFC files is not like merging code | When two people change the same IFC file at the same time, an automatic text merge can produce a broken model. Divide the work by file or by time.

## Handle a client change

1. Write it down as a request with a number.
2. Work out the effects: area, cost, time, other disciplines, permits.
3. Get a decision in writing.
4. Change the model, then regenerate the drawings, schedules and quantities. All of them, not only the affected ones.
5. Check, issue with a new revision, and close the request.

An example: the client wants the kitchen to be 1 m² bigger. The dining room becomes 1 m² smaller, two dimension strings change, the tile quantity changes, and the kitchen's {NetPlannedArea} is 10 instead of 9. The programme from lesson 2 is updated too.

## Final submission checklist

- **Model:** validated, all IDS rules passed, no test objects, correct origin
- **Drawings:** all sheets in the same revision set, the list matches, scale checked on paper
- **Schedules and BOQ:** made from the final model, counts and totals compared
- **Coordination:** all issues closed, or handed over with a name
- **Brief:** each requirement ID from lesson 1 answered with yes, no or changed
- **Files:** named correctly, open without your computer, no links to local folders
- **Rights:** fonts, textures and library objects may be passed on

## Archive

Keep the issued IFC and PDF files, the brief with all decisions, and a note with the software versions. IFC and PDF can be opened in many years' time. A {.blend} file with special add-ons may not.

## Look back

Spend half an hour writing down three things that worked, three that did not, and one thing to change in your project template. The template is where the experience of this project helps the next one.

## Final project

Hand in the complete course house:

1. The IFC model with spaces, materials, classifications and quantities
2. A PDF set with plans, elevations, sections and schedules
3. A BOQ with at least ten traceable lines
4. The IDS and its report
5. One documented revision, from P01 to P02, with an IfcDiff report
6. A one-page answer to the original brief

> tip Test it on someone | Give the package to a colleague who has not taken this course. If they can find the area of bedroom 2, the type of the bathroom door and the latest revision within five minutes, it is ready to submit.
`,
  },
];
