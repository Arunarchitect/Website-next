import type { Reference } from "../../types";

/** Every source used in the course. Cite one in a lesson with {{ref:key}}. */
export const REFERENCES: Record<string, Omit<Reference, "id">> = {
  "riba-plan-of-work": {
    style: "apa",
    text: "RIBA. (2020). RIBA Plan of Work 2020 overview. Royal Institute of British Architects.",
    url: "https://www.architecture.com/knowledge-and-resources/resources-landing-page/riba-plan-of-work",
  },
  neufert: {
    style: "mla",
    text: "Neufert, Ernst, and Peter Neufert. Architects' Data. 4th ed., Wiley-Blackwell, 2012.",
  },
  "ifc43-docs": {
    style: "apa",
    text: "buildingSMART International. (2024). IFC 4.3 documentation (IFC4X3_ADD2).",
    url: "https://ifc43-docs.standards.buildingsmart.org/",
  },
  "iso-16739": {
    style: "apa",
    text: "International Organization for Standardization. (2024). Industry Foundation Classes (IFC) for data sharing in the construction and facility management industries, Part 1: Data schema (ISO 16739-1:2024).",
    url: "https://www.iso.org/standard/84123.html",
  },
  "iso-19650-1": {
    style: "apa",
    text: "International Organization for Standardization. (2018). Information management using building information modelling, Part 1: Concepts and principles (ISO 19650-1:2018).",
    url: "https://www.iso.org/standard/68078.html",
  },
  "iso-19650-2": {
    style: "apa",
    text: "International Organization for Standardization. (2018). Information management using building information modelling, Part 2: Delivery phase of the assets (ISO 19650-2:2018).",
    url: "https://www.iso.org/standard/68080.html",
  },
  "iso-7200": {
    style: "apa",
    text: "International Organization for Standardization. (2004). Technical product documentation: Data fields in title blocks and document headers (ISO 7200:2004).",
  },
  "is-1200": {
    style: "apa",
    text: "Bureau of Indian Standards. Method of measurement of building and civil engineering works (IS 1200, issued in parts by trade).",
  },
  ids: {
    style: "apa",
    text: "buildingSMART International. (2024). Information Delivery Specification (IDS) 1.0.",
    url: "https://github.com/buildingSMART/IDS",
  },
  bcf: {
    style: "apa",
    text: "buildingSMART International. BIM Collaboration Format (BCF).",
    url: "https://technical.buildingsmart.org/standards/bcf/",
  },
  validation: {
    style: "apa",
    text: "buildingSMART International. IFC Validation Service.",
    url: "https://validate.buildingsmart.org/",
  },
  "bonsai-site": {
    style: "apa",
    text: "IfcOpenShell contributors. Bonsai: download and project site.",
    url: "https://bonsaibim.org/",
  },
  "bonsai-090": {
    style: "apa",
    text: "OSArch. (2026, October 20). Bonsai 0.9.0 released.",
    url: "https://osarch.org/2026/10/20/bonsai-0-9-0-released/",
  },
  "bonsai-extension": {
    style: "apa",
    text: "Blender Extensions. Bonsai add-on: versions and compatibility.",
    url: "https://extensions.blender.org/add-ons/bonsai/versions/",
  },
  "bonsai-georef": {
    style: "apa",
    text: "Bonsai documentation. Georeferencing.",
    url: "https://docs.bonsaibim.org/guides/authoring/georeferencing.html",
  },
  "bonsai-walls": {
    style: "apa",
    text: "Bonsai documentation. Creating walls.",
    url: "https://docs.bonsaibim.org/studio/guides/authoring/basic_modeling/creating_walls.html",
  },
  "bonsai-project0": {
    style: "apa",
    text: "Bonsai documentation. Project 0: Designing a room.",
    url: "https://docs-unstable.bonsaibim.org/tutorials/project0.html",
  },
  "bonsai-tabs": {
    style: "apa",
    text: "OSArch Wiki. Bonsai features guide.",
    url: "https://wiki.osarch.org/bonsai-features-guide/",
  },
  "bonsai-2d": {
    style: "apa",
    text: "OSArch Wiki. Bonsai: exporting 2D documentation.",
    url: "https://wiki.osarch.org/bonsai-exporting-2d-documentation/",
  },
  "bonsai-qto": {
    style: "apa",
    text: "OSArch Wiki. Bonsai quantity takeoff.",
    url: "https://wiki.osarch.org/bonsai-quantity-takeoff/",
  },
  "bonsai-troubleshooting": {
    style: "apa",
    text: "Bonsai documentation. Troubleshooting.",
    url: "https://docs.bonsaibim.org/guides/troubleshooting.html",
  },
  "epsg-32643": {
    style: "apa",
    text: "EPSG:32643, WGS 84 / UTM zone 43N.",
    url: "https://epsg.io/32643",
  },
  "blender-camera": {
    style: "apa",
    text: "Blender Manual. Cameras.",
    url: "https://docs.blender.org/manual/en/latest/render/cameras.html",
  },
  ifcopenshell: {
    style: "apa",
    text: "IfcOpenShell documentation, including the IfcTester, IfcDiff, IfcCSV and IfcPatch utilities.",
    url: "https://docs.ifcopenshell.org/",
  },
};
