import type { Course } from "../../types";
import { buildModules, buildPreface } from "../build";
import { FIG } from "./figures";
import { MODULE_1 } from "./module1";
import { MODULE_2 } from "./module2";
import { MODULE_3 } from "./module3";
import { REFERENCES } from "./references";

const preface = buildPreface(
  [
    {
      id: "scope",
      heading: "What this course covers",
      body: `
The course follows one small house from the client's first words to the final submission. On the way it covers:

- Turning a client brief into requirements that can be checked
- Setting up a project with the right units, levels, grid and coordinates
- Modelling architecture with real IFC classes, types and materials
- Adding properties, classifications and quantities
- Making plans, elevations, sections, schedules and sheets from the model
- Checking, issuing and revising openBIM deliverables

The examples use **Bonsai**, a free add-on for Blender that works directly in IFC{{ref:bonsai-site}}. It was called BlenderBIM in the past. The principles are independent of the tool: you can apply them in any program that reads and writes IFC, the open standard published as ISO 16739-1{{ref:iso-16739}}.
`,
    },
    {
      id: "audience",
      heading: "Who it is for",
      body: `
- Architects and architectural technologists
- Civil, structural and MEP engineers
- Designers and draughtspersons moving from 2D CAD to BIM
- BIM coordinators and managers
- Students and graduates in architecture, engineering and construction

You do not need any BIM or IFC experience. It helps if you can read a floor plan and have used a 3D program before.
`,
    },
    {
      id: "prerequisites",
      heading: "What you need",
      body: `
- A computer that runs a current version of Blender
- Blender and Bonsai; lesson 5 explains how to choose matching versions
- Inkscape, for sheet layouts in module 3
- A spreadsheet program
- A second IFC viewer, to check your files independently

All of these are available as free software.
`,
    },
    {
      id: "outcomes",
      heading: "What you will be able to do",
      body: `
- Explain openBIM and the roles of IFC, IDS and BCF
- Set up an architectural project that other disciplines can join
- Model walls, slabs, doors, windows, structure, stairs and rooms as correct IFC objects
- Produce drawings, schedules and quantities that agree with each other
- Validate a model against the standard **and** against the client's requirements
- Issue a complete, revision-controlled openBIM package
`,
    },
    {
      id: "structure",
      heading: "How it is organized",
      body: `
1. **Module 1, lessons 1 to 7:** the brief, the site and the project setup
2. **Module 2, lessons 8 to 15:** the architectural model
3. **Module 3, lessons 16 to 24:** drawings, schedules, quantities and delivery

Each lesson has a short explanation, worked numbers, an exercise and a checklist.
`,
    },
    {
      id: "how-to-use",
      heading: "How to use it",
      body: `
Work through the lessons in order, because each one uses the results of the one before. Do the exercises in your own copy of the course house. Mark each lesson as complete when you can answer its checklist.

> warning Teaching examples | Sizes, build-ups and rules of thumb in this course are for practice. Real projects need local regulations, a surveyor's data and a qualified engineer's design.

> note Software changes | The Bonsai steps were checked against its public documentation in December 2026, around version 0.9. Buttons may move in later versions. The IFC concepts behind them change much more slowly.
`,
    },
  ],
  REFERENCES
);

export const bonsaiCourse: Course = {
  id: 1,
  slug: "bonsai-bim-openbim",
  title: "OpenBIM for Architecture: A Multi-Disciplinary Course",
  description:
    "A practical openBIM workflow for architects, engineers and designers: one small house, from the client's brief to the final IFC, drawings and quantities.",
  thumbnail: FIG.thumb,
  preface: {
    eyebrow: "Preface",
    title: "About this course",
    intro:
      "Learn openBIM by doing it. In 24 short lessons you take a two-storey house from a client's first message to a validated IFC model, a drawing set, schedules and a bill of quantities.",
    ...preface,
  },
  modules: buildModules(
    [
      {
        slug: "client-requirements-project-setup",
        title: "Module 1: Client Requirements and BIM Project Setup",
        lessons: MODULE_1,
      },
      {
        slug: "creating-the-architectural-bim-model",
        title: "Module 2: Creating the Architectural BIM Model",
        lessons: MODULE_2,
      },
      {
        slug: "preparing-client-deliverables",
        title: "Module 3: Preparing Client Deliverables",
        lessons: MODULE_3,
      },
    ],
    REFERENCES
  ),
};
