import type { LessonSource } from "../build";
import { FIG } from "./figures";

export const MODULE_2: LessonSource[] = [
  {
    slug: "ifc-fundamentals",
    title: "IFC Fundamentals",
    description: "Core IFC concepts: entities, types, relationships, property sets and quantities.",
    body: `
## What IFC is

IFC (Industry Foundation Classes) is an open, vendor-neutral data model for buildings and infrastructure. The current version, IFC 4.3, is published as ISO 16739-1:2024{{ref:iso-16739}}. A file with the ending {.ifc} is a text file that follows this model. Other encodings, such as {.ifcXML} and zipped {.ifczip}, also exist.

IFC describes **what things are and how they relate**, not only what they look like. A box becomes a wall because it has the class {IfcWall}, belongs to a storey, has a material and carries properties.

## Class, type and occurrence

- **Class:** the kind of thing, such as {IfcWall}, {IfcDoor} or {IfcSpace}
- **Predefined type:** a finer category, such as {IfcSlab} with {FLOOR}, {ROOF}, {LANDING} or {BASESLAB}
- **Type:** the shared definition, such as {IfcWallType} "W-EXT-200"
- **Occurrence:** one real wall in one real place

Put everything that is the same for all walls of a kind on the **type**: layers, fire rating, manufacturer. Put everything that differs on the **occurrence**: position, length, openings.

> tip Types also save space | When 40 windows share one type, the geometry is stored once and reused 40 times. The file gets smaller, and one edit updates all of them.

## Read one line of a file

{#142=IFCWALL('2O2Fr$t4X7Zf8NOew3FNr2',#5,'Wall-01',$,$,#140,#139,'W1',.SOLIDWALL.);}

- {#142} is a line number. It can change every time the file is saved.
- The first value is the **GlobalId**, a 22-character identifier that should stay with the element for its whole life.
- {$} means "no value". {.SOLIDWALL.} is the predefined type.

Because the line numbers change and the GlobalId should not, always use the GlobalId to refer to an element in comments, issues and comparisons.

## Relationships are objects too

IFC does not simply write "this wall is on the ground floor". It creates a relationship object that connects the two:

- {IfcRelAggregates}: is a part of (storey → building)
- {IfcRelContainedInSpatialStructure}: is located in (wall → storey)
- {IfcRelDefinesByType}: is an occurrence of (wall → wall type)
- {IfcRelDefinesByProperties}: has these properties
- {IfcRelAssociatesMaterial}: is made of
- {IfcRelVoidsElement} and {IfcRelFillsElement}: is cut by, and is filled by (lesson 12)

## Attributes, property sets and quantities

- **Attributes** are fixed by the schema: {GlobalId}, {Name}, {Description}, {PredefinedType}.
- **Property sets** are named groups of properties. Standard ones begin with {Pset_}, for example {Pset_WallCommon} with {IsExternal}, {LoadBearing}, {FireRating} and {ThermalTransmittance}.
- **Quantity sets** begin with {Qto_}, for example {Qto_WallBaseQuantities} with {Length}, {NetSideArea} and {NetVolume}.

If the standard has no property for what you need, make your own set with your own prefix, such as {MF_Finishes}. Never use {Pset_} for a set of your own: that prefix is reserved for buildingSMART.

> warning A name is not data | A wall called "External wall 2h fire" is not a fire-rated external wall to a computer. The information must be in {IsExternal} and {FireRating}.

## The openBIM family

- **IFC** carries the model.
- **IDS** states which information a model must contain, in a form that software can check{{ref:ids}}.
- **BCF** carries comments and issues with a viewpoint, without sending the model again{{ref:bcf}}.
- **bSDD** is an online dictionary of classes and properties.

## Exercise

1. Open {course-house.ifc} in a text editor. Find {IFCPROJECT}, {IFCSITE} and one {IFCBUILDINGSTOREY}.
2. Follow the numbers from the storey to the relationship that connects it to the building.
3. Look up {IfcWall} in the official documentation{{ref:ifc43-docs}} and list five properties of {Pset_WallCommon}.

## Before you move on

- You can explain the difference between a type and an occurrence.
- You can say why the GlobalId matters.
- You know where to look up a class and its standard properties.
`,
  },
  {
    slug: "walls-slabs-roofs-ceilings",
    title: "Walls, Slabs, Roofs and Ceilings",
    description: "Model the main building elements with layered types, correct baselines and clean joints.",
    body: `
## Decide the types first

Before you draw, define the build-ups you need. For the course house:

- {W-EXT-200}: plaster 15 mm, masonry 170 mm, plaster 15 mm = **200 mm**
- {W-INT-100}: plaster 12.5 mm, block 75 mm, plaster 12.5 mm = **100 mm**
- {SLB-150}: reinforced concrete 150 mm
- {FIN-50}: screed and tiles 50 mm

These are teaching examples. Real build-ups depend on structure, climate and local products.

## Walls in Bonsai

The shortcuts below come from the Bonsai documentation{{ref:bonsai-walls}}:

1. Activate the wall tool in the toolbar.
2. If there is no wall type yet, enter a name such as {W-EXT-200} in the top bar and add the {IfcWallType}. Otherwise choose one from the list.
3. Place the 3D cursor at the start point (**Shift + right-click** in Blender's default keymap), with snapping switched on.
4. Press **Shift + A** to add a wall, then set its length and height in the top bar.
5. Repeat for the next wall. **Shift + R** turns a wall by 90°.

### Joints and edits

- **Shift + E:** extend to another element
- **Shift + T:** butt joint
- **Shift + Y:** mitre joint
- **Shift + K:** split
- **Shift + M:** merge
- **Shift + F:** flip the direction

### The baseline

A wall is drawn along a reference line. The thickness lies on one side of it, or is centred on it. **Shift + X**, **Shift + C** and **Shift + V** align the wall to its exterior face, centre line or interior face.

![Three walls of the same thickness placed on the exterior, centre and interior baseline](${FIG.baseline} "The same 200 mm wall on the same reference line, with three different alignments.")

For the course house, the external walls are centred on the grid. If you flip a wall with different layers on each side, check that the outer layer is still outside.

> warning Never scale a wall | Stretching an element with Blender's scale tool also stretches its thickness, and leaves the parameters wrong. Change the length and height through the wall tool.

## Slabs

- Use {IfcSlab} with the right predefined type: {FLOOR}, {ROOF}, {LANDING} or {BASESLAB}.
- Model the **structural slab** and the **floor finish** separately. The finish is an {IfcCovering} of type {FLOORING}. It belongs to the room, while the slab belongs to the building.
- The first-floor slab has its top at +3.100 and is 150 mm thick (lesson 7).

## Wall height

The ground-floor walls run from the top of the ground slab to the underside of the first-floor slab. With the ground slab top at −0.050 and the underside at +2.950, the modelled height is **3.000 m**. The visible height above the finish is 2.950 m. Decide which of these your schedules should show.

## Roofs

- **Flat roof:** one {IfcRoof} that groups the structural slab, insulation, waterproofing and screed. Model falls as real slopes. A fall of 1 in 100 over 8 m is 80 mm, which is enough to affect the parapet and door thresholds.
- **Pitched roof:** an {IfcRoof} made of {IfcSlab} parts with the type {ROOF}, or a framed roof with {IfcMember} and {IfcPlate} parts.

Quantities and materials should be on the **parts**. If you also put them on the parent roof, they will be counted twice.

## Ceilings

A ceiling is an {IfcCovering} with the predefined type {CEILING}. Model it when it affects something: room height, lights, ducts or areas. A painted soffit is a finish, not a ceiling.

## How much detail?

Model what the drawings, quantities and coordination need. Nobody needs individual bricks. Agree on a level of information need for each stage and write it down.

## Exercise

1. Create the four types.
2. Draw the external walls on grid lines A, C, 1 and 3, with mitred corners.
3. Add an internal wall on grid B and a slab for each floor.
4. Measure the outside: it must be 9.000 × 8.000 m.

## Before you move on

- Every wall and slab has a type, a material and a storey.
- The corners are joined, and no walls overlap.
- Slab levels agree with the level table.
- Nothing has been scaled.
`,
  },
  {
    slug: "doors-and-windows",
    title: "Doors and Windows",
    description: "Create parametric door and window types, place them in walls and give them the right data.",
    body: `
## Two parts that belong together

A door in a wall is really three objects: the wall, an **opening** that cuts it, and the door that **fills** the opening. When you place a door with Bonsai's tool, it creates the opening for you. When you move the door, the hole follows. Lesson 12 explains the relationship.

## Types for the course house

- {D-01}: main door, 1000 × 2100 mm, solid timber
- {D-02}: bedroom door, 900 × 2100 mm
- {D-03}: bathroom door, 800 × 2100 mm
- {W-01}: living room window, 1500 × 1200 mm, sill at 900 mm
- {W-02}: bathroom window, 600 × 600 mm, sill at 1500 mm

Check that the heads line up: 900 + 1200 = 2100 mm and 1500 + 600 = 2100 mm. All doors and windows have their head at 2100 mm, so one lintel level works everywhere.

> note Which width is it? | A "900 door" can mean the structural opening, the outside of the frame, or the clear width you walk through. {OverallWidth} in IFC is the overall size of the door including its frame. For accessibility, the **clear** width matters, and it is smaller.

## Place a door in Bonsai

1. Choose the door tool and create a type, or pick one.
2. Place the 3D cursor on the wall where the door should go.
3. Add the door. Check that the wall has been cut.
4. Set the exact distance from the nearest corner or grid line.
5. Set the door swing.

Windows work in the same way, with a sill height. The first Bonsai tutorial, a single room with two doors and two windows, is good practice{{ref:bonsai-project0}}.

## Swing and handing

The operation, for example {SINGLE_SWING_LEFT}, is stored in {OperationType}. The direction depends on the local axis of the door, so rotate or flip it with the tool.

> warning Do not mirror with a negative scale | Scaling a door by −1 makes it look right on your screen, but the handing in the data may be wrong, and other software may show it differently.

## Data that matters

- **{Pset_DoorCommon}:** {IsExternal}, {FireRating}, {AcousticRating}, {SecurityRating}, {HandicapAccessible}
- **{Pset_WindowCommon}:** {IsExternal}, {ThermalTransmittance}, {GlazingAreaFraction}
- **Mark:** the number on the schedule, such as D-01. Use one agreed place for it, usually the type name for the type mark, and {Tag} or {Name} for the instance.

Put the fire rating on the type if it applies to all doors of that type. If only one door is fire-rated, it needs its own type.

## Common mistakes

- A door is placed but the wall is not cut, because the door has no opening relationship.
- The threshold is at the structural level instead of the finished floor level.
- The swing hits another door, a sanitary fitting or a light switch.
- A window's sill is above the furniture on the plan, but its head is above the lintel.

## Exercise

1. Create the five types and place the ground-floor doors and windows.
2. Move one door by 300 mm and check that the opening follows.
3. Set {IsExternal} on every door and window.
4. Count the doors in the model and on your sketch. The numbers must match.

## Before you move on

- Every door and window has a type with a mark.
- Every one of them fills an opening.
- All heads are at 2100 mm.
- Swings have been checked in plan.
`,
  },
  {
    slug: "columns-beams-stairs",
    title: "Columns, Beams and Stairs",
    description: "Place profile-based structure on the grid and work out a stair that really fits.",
    body: `
## Who owns the structure?

The architect often places first-guess columns and beams to test the design. The structural engineer then decides the real sizes. Agree who owns these elements. If both models contain the same column, quantities double and clash checks fill with false results.

> warning Sizes come from the engineer | The dimensions in this lesson are placeholders for practice. Do not use them for construction.

## Columns and beams are profiles

A column or beam is a **profile** (its cross-section) pushed along an **axis**. In IFC the type carries an {IfcMaterialProfileSet}, which joins the profile and the material.

- Columns: {IfcColumn}, type {COL-RC-200x400}
- Beams: {IfcBeam}, type {BM-RC-200x400}
- Smaller members such as rafters, purlins and posts: {IfcMember}

### In Bonsai

1. Create a type with a parametric profile, such as a 200 × 400 mm rectangle.
2. Snap to a grid intersection and add the column. Set its height.
3. Set the **cardinal point**, the point of the profile that sits on the axis. For a beam under a slab, use the top centre, so that a change in depth grows downwards.
4. Cut or extend the ends so that the beam meets the face of the column.

When a beam and a slab are cast together, decide whether the beam depth includes the slab. A 400 mm deep beam below a 150 mm slab projects by 250 mm if the depth includes the slab, and by 400 mm if it does not.

## Stairs: calculate first, model second

The floor-to-floor height of the course house is 3150 mm.

1. **Number of risers:** 3150 ÷ 150 = **21** risers of exactly 150 mm.
2. **Going:** choose 270 mm.
3. **Comfort check:** 2 × riser + going = 300 + 270 = **570 mm**. Common guidance puts this between about 550 and 700 mm. Check the limits in your local rules.
4. **Two flights:** 11 risers in the first flight and 10 in the second.
5. **Goings per flight:** always one fewer than the risers, so 10 and 9.
6. **Length of the longer flight:** 10 × 270 = **2700 mm**.
7. **With a 1000 mm half landing:** 2700 + 1000 = **3700 mm** of clear length.

![Section of a stair with two flights of eleven and ten risers and a half landing](${FIG.stair} "21 risers of 150 mm make 3150 mm. The half landing is 11 × 150 = 1650 mm above the lower floor.")

> tip All risers must be equal | People trip on a riser that differs by a few millimetres. Measure the risers from finished floor to finished floor, not from slab to slab, or the first and last step will be wrong.

## Headroom

Measure vertically from the line of the step edges to whatever is above. A clear headroom of at least 2.0 m is a common minimum, and many rules ask for more. The edge of the slab opening on the first floor is usually the critical point.

## A stair in IFC

An {IfcStair} is an assembly. It holds no geometry of its own when it is made of parts:

- {IfcStairFlight}: with {NumberOfRisers}, {RiserHeight} and {TreadLength}
- {IfcSlab} with the type {LANDING}
- {IfcRailing}: handrail or guardrail

Bonsai can create a parametric stair flight from the total height, the number of risers and the tread length. Place two flights and a landing, then aggregate them into one stair.

## Exercise

1. Place columns at the grid intersections and one beam along grid 2.
2. Model the stair with the numbers above.
3. Recalculate for a floor-to-floor height of 3000 mm. How many risers would you choose, and how high is each?

> note Check your answer | 20 risers of 150 mm. With 18 risers each would be 166.7 mm, which is also possible in many places, but steeper.

## Before you move on

- Every column and beam has a profile, a material and a type.
- It is clear which discipline owns them.
- The stair arrives exactly at +3.150.
- You have measured the headroom.
`,
  },
  {
    slug: "openings-and-voids",
    title: "Openings and Voids",
    description: "Cut walls and slabs with real IFC openings instead of destructive geometry edits.",
    body: `
## How IFC cuts a hole

IFC never deletes part of a wall. It keeps the full wall and adds an {IfcOpeningElement} that is subtracted from it. A door or window then fills the opening.

![Diagram: a wall is voided by an opening element, and the opening is filled by a door](${FIG.opening} "Wall → IfcRelVoidsElement → opening → IfcRelFillsElement → door.")

This has real benefits:

- The wall stays parametric. You can still change its length or height.
- Both gross and net quantities can be calculated.
- Delete the door and its opening, and the wall is whole again.

> warning Do not cut by hand | Editing the mesh of a wall, or using a Blender Boolean modifier and applying it, destroys the wall's parametric shape. Other programs will see a strange solid without an opening.

## Openings without a door

Not every hole has a filling: archways, serving hatches, niches and pipe penetrations. In Bonsai{{ref:bonsai-walls}}:

1. Select the wall.
2. Choose **Add Void** in the top bar, or press **Shift + O**.
3. Set the size and position of the opening.
4. Hide the openings again when you are finished.

A **recess** does not go all the way through. IFC distinguishes the predefined types {OPENING} and {RECESS}.

## Openings in slabs

The stair needs a hole in the first-floor slab. There are two ways:

- **Draw the slab outline around it.** Good when the shape is a permanent part of the slab.
- **Add an opening element.** Good when the hole belongs to something else, such as a stair or a shaft, and may move.

Use one method for the whole project. For the course house, use an opening that covers the stair flights, and check the headroom from lesson 11.

## Penetrations for services

When the mechanical engineer needs a hole through a wall, the usual process is:

1. The engineer sends an IFC with {IfcVirtualElement} or {IfcBuildingElementProxy} objects of type {PROVISIONFORVOID}, which mean "please provide a hole here".
2. The architect and structural engineer check them.
3. The owner of the wall creates the real {IfcOpeningElement}.

A request is not an opening until the owner of the wall accepts it. Keep the discussion in BCF{{ref:bcf}}.

## Gross and net: a worked example

Take a separate test wall, 9.000 m long, 2.950 m high and 0.200 m thick. The height is measured above the finished floor, so it is 50 mm less than the modelled wall in lesson 9. It has one door of 1.0 × 2.1 m and two windows of 1.5 × 1.2 m.

- Gross side area: 9.000 × 2.950 = 26.55 m²
- Openings: 2.10 + 2 × 1.80 = 5.70 m²
- Net side area: 26.55 − 5.70 = **20.85 m²**
- Net volume: 20.85 × 0.200 = **4.17 m³**

You will use this wall again in lesson 21.

## Exercise

1. Add an arch between the living and dining rooms: 1200 × 2400 mm, without a door.
2. Cut the first-floor slab for the stair.
3. Model the test wall from the example in a separate file, and compare Bonsai's net area with 20.85 m².

## Before you move on

- All holes are opening elements or part of a planned outline.
- There are no applied Boolean cuts.
- No opening remains where a door was deleted.
- The slab opening gives enough headroom.
`,
  },
  {
    slug: "spaces-rooms-and-zoning",
    title: "Spaces, Rooms and Zoning",
    description: "Create IFC spaces for every room, group them in zones and compare them with the programme.",
    body: `
## Why empty space needs an object

Clients pay for rooms, not walls. An {IfcSpace} is the volume of a room. It gives you room numbers, areas, finishes, occupancy and the basis for energy and facility management.

## Where a space begins and ends

- **Sideways:** to the finished face of the walls, for net area
- **Downwards:** to the finished floor
- **Upwards:** to the ceiling, or to the underside of the slab if there is no ceiling

Rooms that are open to each other, such as living and dining, still need separate spaces. The line between them is a *virtual boundary*.

## Create spaces in Bonsai

1. Finish the walls first. A gap in a corner makes the space leak out.
2. Set the correct storey as the default container.
3. Place the 3D cursor inside the room and generate the space from the cursor position, or select the surrounding walls and generate spaces from them.
4. Set {Name} to the room number and {LongName} to the room name.
5. Check the height and the area.

> warning Compare one room by hand | Some Bonsai versions have left a small gap between the space and the walls when spaces were generated *from walls*. Measure one room yourself before you trust all of them.

## Data for each room

- {Name}: {G01}; {LongName}: {Living}
- {PredefinedType}: {INTERNAL}, {EXTERNAL} for a balcony, {PARKING}, {GFA} for a gross floor area
- {Pset_SpaceCommon}: {IsExternal}, {PubliclyAccessible}, {HandicapAccessible}, **{NetPlannedArea}**
- {Qto_SpaceBaseQuantities}: {NetFloorArea}, {GrossFloorArea}, {NetPerimeter}, {Height}

{NetPlannedArea} is where the target from lesson 2 belongs. The brief and the result then sit side by side in the same object:

- G01 Living: planned 16.0 m², modelled 16.4 m² → +2.5%
- G03 Kitchen: planned 9.0 m², modelled 8.3 m² → −7.8%, needs a decision

Agree on a tolerance, for example ±5%, before you look at the results.

## Zones

An {IfcZone} groups spaces that belong together, wherever they are. A space can belong to several zones:

- {Private}: all bedrooms and bathrooms
- {Public}: living, dining, family
- {Step-free}: every room the grandmother uses without climbing stairs

A fire compartment, a flat and an air-conditioned area are also zones. Do not use storeys for this.

> tip Colour by zone | A plan coloured by zone is one of the quickest drawings to make and one of the easiest for a client to understand. It also shows rooms that you forgot to assign.

## Exercise

1. Create a space for every room in the programme.
2. Enter the planned area from lesson 2 and calculate the difference.
3. Create the three zones.
4. Compare the total net area with 95 m².

## Before you move on

- The number of spaces equals the number of rooms in the programme.
- No spaces overlap.
- Every space has a number, a name and a planned area.
- Differences above your tolerance are explained or corrected.
`,
  },
  {
    slug: "materials-and-classifications",
    title: "Materials and Classifications",
    description: "Assign layered materials, separate them from appearance, and add classification codes.",
    body: `
## Material and appearance are two things

- **Material** says what something is made of: {Concrete C25/30}. It is used for quantities, cost and performance.
- **Style** says what it looks like: grey, rough, 20% transparent. It is used for pictures and drawings.

A wall can be painted white and still be made of brick. In IFC the material is an {IfcMaterial} and the appearance is an {IfcSurfaceStyle}. A Blender material alone tells the receiver nothing about concrete.

## Four ways to assign a material

- **Single material:** a solid concrete column
- **Layer set** ({IfcMaterialLayerSet}): walls, slabs and roofs with layers through their thickness
- **Profile set** ({IfcMaterialProfileSet}): beams and columns, joining material and cross-section
- **Constituent set** ({IfcMaterialConstituentSet}): objects with named parts, such as a window with *frame* and *glazing*

![Section of the external wall with three layers adding up to 200 mm](${FIG.layers} "Layer set of W-EXT-200. The sum of the layers is the thickness of the wall.")

Assign the set to the **type**. The occurrences then store only how the layers are placed: the direction and the offset from the reference line.

## Name materials so that they can be used

- Good: {Concrete C25/30}, {Cement plaster 1:4}, {Vitrified tile 600x600}
- Bad: {grey}, {Material.001}, {conc}, {Concrete (2)}

One material, one name. "Conc." and "Concrete" become two lines in the bill of quantities. Use the {Category} attribute ({concrete}, {steel}, {wood}…) to group them.

## Classification

A classification gives each element a code from a published system, so that people and software can sort it in the same way in every project.

- **Uniclass:** used in the UK
- **OmniClass** and **MasterFormat:** used in North America
- **A national or company schedule of rates:** often the most useful system for costing

In IFC an {IfcClassificationReference} links the element or its type to the code. An element can carry several codes from different systems, for example one for the specification and one for the cost plan.

### In Bonsai

1. Open **Project Overview → Classifications** and load a system. Libraries are available as IFC files, and Bonsai can also search the bSDD.
2. Select a type, not single occurrences.
3. Assign the code from the list.

> warning Never type codes from memory | Codes change between editions, and one wrong character puts the element in another category. Pick them from the loaded table, and record the edition you used.

## Check for gaps

Before you continue, list all elements **without** a material and all types **without** a code. A few exceptions are normal: openings and spaces have no material.

## Exercise

1. Create the layer sets for {W-EXT-200} and {W-INT-100} and check the totals.
2. Give the windows a constituent set with frame and glazing.
3. Load one classification system and classify all wall, slab, door and window types.

## Before you move on

- Every physical element has a material, usually through its type.
- The sum of the layers equals the modelled thickness.
- There are no duplicate or automatic names.
- The system and its edition are recorded.
`,
  },
  {
    slug: "model-validation-and-quality-checks",
    title: "Model Validation and Quality Checks",
    description: "Check the file, the data and the coordination separately, and record what you find.",
    body: `
## Four different questions

"Is the model OK?" is really four questions, each with its own tool:

1. **Is it a valid IFC file?** Syntax and schema rules
2. **Does it contain the required information?** Requirements of this project
3. **Is the geometry right?** Position, joints, duplicates, clashes
4. **Is it a good building?** Only a person can answer this

> warning Valid is not the same as correct | A file can pass every schema check and still have a bedroom without a door.

## 1. Check the file

Upload the IFC to the free buildingSMART Validation Service{{ref:validation}}. It checks the syntax, the schema and the formal rules of the standard. It does **not** know your project's requirements. Bonsai also has validation tools in the **Quality and Coordination** tab.

> note Before you upload | The service is an online tool. If the project is confidential, check that you are allowed to upload the model, or use the offline tools of IfcOpenShell{{ref:ifcopenshell}}.

## 2. Check the information with IDS

An IDS file lists requirements that software can check. Version 1.0 was approved by buildingSMART in June 2024{{ref:ids}}. Each specification has two parts:

- **Applicability:** which elements it is about
- **Requirements:** what they must have

Written in words, a small IDS for the course house could say:

- Every {IfcWall} must have {Pset_WallCommon.IsExternal}.
- Every {IfcDoor} must have a type and a value for {Pset_DoorCommon.FireRating}.
- Every {IfcSpace} must have a {Name}, a {LongName} and a {NetPlannedArea}.
- Every {IfcSlab} must have a material.

Run it with **IfcTester**, which is part of IfcOpenShell and available in Bonsai. The report lists every element that fails.

IDS checks *data*. It cannot check that a corridor is 1.2 m wide or that two walls meet properly.

## 3. Check the geometry

- **Duplicates:** two walls in the same place. Sort by position, or compare the quantities with a hand calculation.
- **Orphans:** elements without a storey
- **Wrong class:** look for {IfcBuildingElementProxy}. Each one means "I didn't know what this was".
- **Gaps:** wall corners, and walls that stop below the slab
- **Clashes:** structure against ducts, doors against columns

Clash results need sorting. One badly placed duct can create 40 clashes. Group them by cause, and ignore contacts that are intended, such as a beam that sits in a wall.

## 4. Walk through it

1. Go through every room at eye height, 1.6 m.
2. Open each door in your mind. Does it hit something?
3. Follow the grandmother from the gate to her bed and bathroom without a step.
4. Compare the model with the requirement IDs from lesson 1.

## Record issues with BCF

A BCF issue contains a title, a description, a person, a status and a camera position. It refers to the elements by GlobalId{{ref:bcf}}. The receiver can click it and see exactly what you saw, in their own software.

Write issues that can be closed: "Door D-02 on the first floor opens against column B/2; please move the door 200 mm east", not "door problem".

## Exercise

1. Validate your IFC online and read the whole report.
2. Write an IDS with the four rules above and run it.
3. Make three mistakes on purpose in a copy: delete a material, rename a storey, and duplicate a wall. Which check finds which mistake?
4. Create two BCF issues.

> note What you should find | The IDS finds the missing material, if it has a rule for that class. The duplicated wall passes both the file check and the IDS, because it is valid and has all its data. Only a geometry or quantity check finds it.

## Before you move on

- The file has no syntax or schema errors.
- All IDS rules pass, or the exceptions are written down.
- There are no proxies or orphans that you cannot explain.
- Open issues have an owner and a date.
`,
  },
];
