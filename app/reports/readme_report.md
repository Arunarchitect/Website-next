# Reports: frontend (Next.js, `app/reports/`)

Editor UI for the Quarto-based reports feature. It lists reports, creates them
under an organisation / project, edits them section by section with a live
Markdown preview, uploads images, exports HTML / PDF / Word, and has a
"Copy for AI" / "Paste JSON" tool for AI-assisted editing.

Save this file as `app/reports/README.md`. The backend is documented in
`reports/README.md` in the Django repo.

---

## 1. Files

```
app/reports/
  page.tsx                  List + create (organisation / project dropdowns, filters, delete)
  api.ts                    apiFetch(), downloadReport(), Report type
  [id]/
    page.tsx                Reader page for signed-in people
    ReportReader.tsx        The finished report (cover, contents, text, download)
    readerMarkdown.ts       Turns Quarto-only syntax into plain Markdown for the reader
    ShareDialog.tsx         Guest link and client access on / off
    edit/page.tsx           Editor page: outline, pictures, saving, export, AI assistant
    SectionCard.tsx         One section: visual editor, or Markdown with preview
    VisualEditor.tsx        Word-style editor (Milkdown); reads and writes Markdown
    EditorToolbar.tsx       Formatting buttons for the visual editor
    editorTypes.ts          Shared editor types; needsMarkdown()
    ReportJsonTool.tsx      JSON build / validate / apply logic and the Paste dialog
  shared/[token]/page.tsx   Guest page: same reader, no account needed
```

There is no shared API module. Each page defines the same small `api()` helper
inline (see section 3).

## 2. Setup

Dependencies (pnpm):

```bash
pnpm install @milkdown/crepe @milkdown/kit @uiw/react-codemirror @codemirror/lang-markdown react-markdown remark-gfm
```

Environment (`.env.local`):

```
NEXT_PUBLIC_HOST=http://localhost:8000
```

`NEXT_PUBLIC_HOST` is the API base URL with no trailing slash. It is the only
environment variable used.

Routes: `/reports` (list), `/reports/<id>` (reader), `/reports/<id>/edit` (editor)
and `/reports/shared/<token>` (guest link, no sign-in, hidden from search engines,
shown without the site menu and footer). **Share → Revoke link** ends a guest link.

Buttons follow the API: `can_edit` (owner, admin, manager, member) shows **Edit**;
`can_manage` (owner, admin, manager) shows **Share** and delete.
Clients only get reports with `shared_with_clients` on. The server enforces all of it.

## 3. Auth and API helper

Same scheme as the other Modelflick pages (for example `project_api.ts`): the
token lives in `localStorage` under the key `access` and is sent as
`Authorization: Bearer <token>`.

```ts
const API = process.env.NEXT_PUBLIC_HOST;

function getToken(): string {
  if (typeof window === "undefined") return "";
  return localStorage.getItem("access") ?? "";
}

const api = (path: string, init: RequestInit = {}) => {
  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string>),
    Authorization: `Bearer ${getToken()}`,
  };
  if (!(init.body instanceof FormData) && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json"; // JSON by default
  }
  return fetch(`${API}/api/reports${path}`, { ...init, headers });
};
```

- For `FormData` uploads, do not set `Content-Type`; the browser adds the
  multipart boundary. The helper already handles this.
- No cookies/`credentials: "include"`: this is token auth.
- There is no token refresh. A 401 after a long idle means log in again.

## 4. Pages

### `/reports` (list)

- Loads `GET /docs/options/` (organisations and projects the user can create under)
  and `GET /docs/?organisation=&project=` (filtered list).
- Create form: title, organisation (required), project (optional, filtered by
  the chosen organisation). `POST /docs/`, then creates a first empty
  "Summary" section and redirects to the editor.
- Delete asks for confirmation (also deletes image files on the server).

### `/reports/[id]/edit` (editor)

- Loads `GET /docs/<id>/`, which includes `sections` and `images`.
- Text is edited visually, like Word. Click in the text, then use the toolbar:
  style (normal, heading, subheading), bold, italic, link, lists, table,
  picture, undo and redo. Hover a table edge to add rows or columns.
- **What is stored is still Markdown**, because export, the reader page and the
  AI assistant use it. Text you don't touch is saved exactly as it was. An
  edited table only gets its columns padded.
- **More → Edit as Markdown** shows the Markdown with a live preview. The choice
  is remembered in the browser (`rp-edit-mode`).
- Sections with Quarto-only syntax (`:::`, `{{< >}}`, `{width=..}`, `$$`) always
  open as Markdown, because the visual editor would damage it. The rule is
  `needsMarkdown()` in `editorTypes.ts`.
- Changes save by themselves about a second after you stop typing
  (`PATCH /sections/<id>/`). Export and **View report** save first.
- **⋯** on a section: edit with AI, move, delete. Sections can also be dragged
  in the outline.

### Section title

The name in the outline follows the first heading in the section's text.

## 5. Images

- Upload: **Picture** in the toolbar, or paste or drop a file into the text →
  `POST /docs/<id>/upload_image/`. It is placed below the paragraph with the cursor.
- **Insert** under a thumbnail places a picture that is already uploaded.
- Text refers to images only as `![caption](img:ID)`.
- Preview: `ReactMarkdown` gets `urlTransform`, which maps `img:ID` to the real
  URL from `images` (falls back to `defaultUrlTransform`). Image files are
  public media URLs, so they need no token.
- Export: the backend resolves `img:ID` to the real file.
- Never paste raw image URLs into content.

## 6. Preview limitations

The preview is plain Markdown (`react-markdown` + `remark-gfm`: tables, task
lists). Quarto-only syntax (callouts `::: {.callout-note}`, `@fig-x`
cross-references, `{#fig-x}` attributes, executable chunks, `{{< pagebreak >}}`)
is **not** rendered in the preview; it only takes effect in the exported file.
Code chunks are never executed on export.

## 7. Copy for AI / Paste JSON

Implemented in `ReportJsonTool.tsx`. Frontend-only: validation runs in the
browser and changes are applied through the existing section endpoints. No
backend endpoint is involved.

### Flow

1. **Copy for AI** (report header = all sections; a section's button = that
   section only). The JSON contains instructions for the AI and a `request`
   placeholder `<<WRITE YOUR CHANGE HERE>>`.
2. Replace the placeholder with the instruction, paste into an AI, copy its reply.
3. **Paste JSON** → paste → **Validate** → review → **Apply**.

### Copied JSON (`format: "modelflick-report"`, `version: 1`)

| Key | Meaning |
|---|---|
| `request` | Placeholder for the instruction |
| `instructions` | Rules for the AI |
| `report` | `{id, title, organisation, project}` |
| `images` | `[{id, caption, use}]`, where `use` is the exact reference text |
| `outline` | `[{id, title}]` of all sections (context for a one-section copy) |
| `sectionsNote` | How many sections are listed |
| `sections` | `[{id, title, content}]` |

### Pasted JSON (what the AI returns)

```json
{
  "format": "modelflick-report",
  "version": 1,
  "report": { "id": 3 },
  "sections": [
    { "id": 12, "content": "## Summary\n..." },
    { "id": 14, "delete": true },
    { "title": "Risks", "content": "## Risks\n...", "after": 12 }
  ]
}
```

| Entry | Effect |
|---|---|
| `{id, title?, content?}` | Edits that section; only the fields sent change. `content` is the full new text |
| `{id, delete: true}` | Deletes the section |
| `{title?, content, after?}` (no `id`) | New section. `after` = id of the section it follows; omitted = at the end. Title defaults to the first heading |

Sections left out of the reply are **never** changed or deleted. Reordering is
not supported through JSON (use ↑ ↓, or add with `after`).

### Validation rules

Errors (block Apply, nothing is changed):

- not valid JSON (code fences and surrounding chatter are tolerated)
- JSON copied from a different report (`report.id` mismatch)
- `sections` missing or empty
- unknown or duplicate section `id`
- a new section without `content`
- title over 200 characters, content over 100,000 characters
- content starting with a YAML front-matter block (`--- ... ---`)
- malformed `img:` reference, or an `img:ID` that is not an image of this report
- `after` pointing at an unknown section or one that the paste deletes
- **unsaved edits exist** in the editor (save first so they are not overwritten)

Notes (warnings only): image links that are not uploaded report images,
executable code chunks, empty new content, images no longer used by any section.

### Apply order

Deletes, then new sections (created at their final position), then edits plus
any `order` shifts the inserts caused. Failures are collected per call and shown
in the dialog; the page reloads afterwards either way.

### Images and JSON

A prepared `.json` file (**Or choose a .json file**) can carry new pictures in
`newImages: [{key, caption, data}]` (`data` = base64 data URL, max 10 MB each). Text refers to them
as `![caption](img:new-KEY)`; Apply uploads them first and swaps in the real ids.
If an upload fails, no section is changed.

A chat AI can't write picture data. The AI may move, reuse or remove
`![caption](img:ID)` references, using only ids from `images`. To add a new
picture, upload it with **+ Image**; it appears in the list on the next copy.

## 8. Types (shared via `ReportJsonTool.tsx`)

```ts
type Section = { id: number; report: number; title: string; content: string; order: number };
type ReportImage = { id: number; url: string; caption: string; markdown: string };
type ReportMeta = { id: number; title: string; organisation_name: string; project_name: string | null };
```

The editor page extends this with `organisation`, `project`, `sections`, `images`.

## 9. Styling

Plain inline styles, no Tailwind classes, so the pages do not depend on the
inventory UI classes. Restyle freely; behaviour does not depend on the styles.

## 10. Extending

- **Edit with AI button**: needs a Django endpoint that calls the Anthropic API
  (keep the key server-side). Send one section's text plus the instruction and
  return the new section text.
- **Reorder via JSON**: accept an `order` array of section ids and PATCH `order`.
- **Shared API module**: move `api()` into `lib/` and import it in all three files.
- **Token refresh**: add refresh logic to `api()` if the login stores a refresh token.
- **Navbar / Tools link**: add `/reports` to the navigation.

## 11. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `/reports` shows 404 | `app/reports/page.tsx` missing |
| 401 on every request | `access` not in localStorage, or `NEXT_PUBLIC_HOST` unset/wrong. Check the request has `Authorization: Bearer eyJ...` |
| CORS error | Add the frontend origin to `CORS_ALLOWED_ORIGINS` in Django and allow the `Authorization` header |
| URL is `undefined/api/reports/...` | `NEXT_PUBLIC_HOST` is missing in `.env.local` (restart `pnpm dev` after editing) |
| Failed to load organisations | Not logged in, or the user has no non-client organisation membership |
| Export is missing recent edits | Section not saved. Save every section before exporting |
| Image shows as broken in preview | The `img:ID` is not in this report's `images`, or the backend media URL is unreachable |
| Paste JSON says "unsaved edits" | Save (or reload) before pasting, then paste again |
| Preview differs from the export | Expected for Quarto-only syntax (section 6) |