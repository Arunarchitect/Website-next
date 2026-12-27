"use client";

import { useEffect, useMemo, useState } from "react";
import { getApiErrorMessage, importRows, type ImportResult } from "./inventoryApi";

// Sheet header (lowercase) -> field the API understands. Anything else is ignored.
const HEADER_MAP: Record<string, string> = {
  object: "name", item: "name", name: "name",
  type: "variant", variant: "variant",
  color: "color", colour: "color",
  custodian: "custodian", owner: "custodian",
  category: "category",
  subcategory: "subcategory", "sub category": "subcategory", "sub-category": "subcategory",
  space: "location", location: "location",
  brand: "brand",
  condition: "condition",
  quantity: "qty_have", qty: "qty_have", "qty have": "qty_have",
  "qty needed": "qty_needed",
  unit: "unit", uom: "unit", "unit of measure": "unit",
  rate: "rate",
  remarks: "remarks",
};

const FIELD_LABELS: Record<string, string> = {
  name: "Item", variant: "Variant", color: "Color", custodian: "Custodian",
  category: "Category", subcategory: "Subcategory", location: "Location", brand: "Brand",
  condition: "Condition", qty_have: "Have", qty_needed: "Need", unit: "Unit", rate: "Rate", remarks: "Remarks",
};

const PREVIEW_ROWS = 50;

interface Parsed {
  rows: Record<string, string>[];
  fields: string[]; // recognised fields, in sheet order
  ignored: string[]; // headers that are not imported
  noName: number; // rows dropped because they have no item name
  badQty: number[]; // indexes in `rows` whose quantity is not a number
}

/** Index of the quote that closes the cell opened at `start`, or -1 when the
 * opening quote is just part of the text (for example `"A" grade`). */
function closingQuote(text: string, start: number, delim: string): number {
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] !== '"') continue;
    if (text[i + 1] === '"') {
      i++;
      continue;
    }
    const after = text[i + 1];
    return after === undefined || after === delim || after === "\n" ? i : -1;
  }
  return -1;
}

/** Splits CSV/TSV text into cells. Quoted cells may hold delimiters, line
 * breaks and doubled quotes. */
function splitCells(source: string, delim: string): string[][] {
  const text = source.replace(/\r\n?/g, "\n");
  const table: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let cellStart = true;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (cellStart && ch === '"') {
      const end = closingQuote(text, i, delim);
      if (end !== -1) {
        cell = text.slice(i + 1, end).replace(/""/g, '"');
        i = end;
        cellStart = false;
        continue;
      }
    }
    if (ch === delim) {
      row.push(cell);
      cell = "";
      cellStart = true;
    } else if (ch === "\n") {
      row.push(cell);
      table.push(row);
      row = [];
      cell = "";
      cellStart = true;
    } else {
      cell += ch;
      cellStart = false;
    }
  }
  row.push(cell);
  table.push(row);
  return table.filter((r) => r.some((c) => c.trim()));
}

/** "1,200" and "1,20,000" -> plain numbers. Everything else is left alone. */
const cleanQty = (v: string) => (/^\d{1,3}(,\d{2,3})+(\.\d+)?$/.test(v) ? v.replace(/,/g, "") : v);

const isQty = (v: string | undefined) => v === undefined || (Number.isFinite(Number(v)) && Number(v) >= 0);

function parse(source: string): Parsed {
  const text = source.replace(/^\uFEFF/, "");
  const firstLine = text.split(/\r?\n/).find((l) => l.trim()) ?? "";
  const table = splitCells(text, firstLine.includes("\t") ? "\t" : ",");
  const headers = (table[0] ?? []).map((h) => h.trim());
  const keys = headers.map((h) => HEADER_MAP[h.toLowerCase()] ?? "");

  const all = table.slice(1).map((cells) => {
    const row: Record<string, string> = {};
    keys.forEach((key, i) => {
      const v = (cells[i] ?? "").trim();
      if (key && v) row[key] = key.startsWith("qty_") ? cleanQty(v) : v;
    });
    return row;
  });
  const rows = all.filter((r) => r.name);

  return {
    rows,
    fields: [...new Set(keys.filter(Boolean))],
    ignored: headers.filter((h, i) => h && !keys[i]),
    noName: all.length - rows.length,
    badQty: rows.flatMap((r, i) => (isQty(r.qty_have) && isQty(r.qty_needed) ? [] : [i])),
  };
}

interface Props {
  projectId: number;
  onDone: () => Promise<void>;
  onClose: () => void;
}

export default function ImportPanel({ projectId, onDone, onClose }: Props) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [result, setResult] = useState<ImportResult | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  const { rows, fields, ignored, noName, badQty } = useMemo(() => parse(text), [text]);
  const bad = useMemo(() => new Set(badQty), [badQty]);
  const pasted = text.trim() !== "";
  const noNameColumn = pasted && !fields.includes("name");

  async function run() {
    setBusy(true);
    setErr("");
    try {
      setResult(await importRows(projectId, rows));
      await onDone();
    } catch (e) {
      setErr(getApiErrorMessage(e, "Couldn’t import the rows."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Import from a sheet"
        className="my-4 w-full max-w-4xl rounded-lg bg-white p-5 shadow-xl"
      >
        <h2 className="text-lg font-semibold text-slate-900">Import from a sheet</h2>
        <p className="mt-1 text-sm text-slate-600">
          Copy the rows from Excel or Google Sheets, header row included, and paste them here, or choose
          a CSV file. Check the preview before you import.
        </p>
        <details className="mt-1 text-sm text-slate-600">
          <summary className="cursor-pointer underline">Which columns are read?</summary>
          <p className="mt-1">
            Object, Type, Color, Custodian, Category, SubCategory, Space, Brand, Condition, Quantity, Qty
            needed, Unit, Rate and Remarks, matched by name. Color can be a hex code (#A1B2C3) or a basic name
            like white. Unit can be kg, g, m, sqm, litre, nos and so on; blank means count. New
            categories, subcategories and spaces are created for you. Rows with no quantity import as 1.
          </p>
        </details>

        {!result && (
          <>
            <input
              type="file"
              accept=".csv,.tsv,.txt"
              aria-label="Choose a CSV or TSV file"
              className="mt-3 block w-full text-sm"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (file) setText(await file.text());
              }}
            />
            <textarea
              aria-label="Sheet rows"
              className="mt-3 h-32 w-full rounded border border-slate-300 p-2 font-mono text-xs text-slate-900 focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-300"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Paste rows here"
              spellCheck={false}
            />
          </>
        )}

        {!result && noNameColumn && (
          <p role="alert" className="mt-2 text-sm text-rose-700">
            No item column found. The first row must be the headers, with a column called Object, Item or
            Name.
          </p>
        )}

        {!result && pasted && !noNameColumn && (
          <div className="mt-3 space-y-2 text-sm">
            <p className="font-medium text-slate-900">
              {rows.length} item{rows.length === 1 ? "" : "s"} ready to import
            </p>
            {badQty.length > 0 && (
              <p role="alert" className="rounded bg-amber-50 p-2 text-amber-900">
                {badQty.length} row{badQty.length === 1 ? " has a quantity" : "s have quantities"} that{" "}
                {badQty.length === 1 ? "is" : "are"} not a plain number (row{" "}
                {badQty.slice(0, 5).map((i) => i + 1).join(", ")}
                {badQty.length > 5 && "…"}). The server would use the default instead (1 owned, 0
                needed). Check that the columns line up.
              </p>
            )}
            {noName > 0 && (
              <p className="text-amber-800">
                {noName} row{noName === 1 ? "" : "s"} without an item name will be left out.
              </p>
            )}
            {ignored.length > 0 && <p className="text-slate-600">Columns not imported: {ignored.join(", ")}</p>}

            {rows.length > 0 && (
              <div className="max-h-72 overflow-auto rounded border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-slate-100 text-slate-700">
                    <tr>
                      <th className="px-2 py-1.5 font-medium">#</th>
                      {fields.map((k) => (
                        <th key={k} className="whitespace-nowrap px-2 py-1.5 font-medium">
                          {FIELD_LABELS[k] ?? k}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, PREVIEW_ROWS).map((r, i) => (
                      <tr key={i} className={`border-t border-slate-100 align-top ${bad.has(i) ? "bg-amber-50" : ""}`}>
                        <td className="px-2 py-1.5 text-slate-500">{i + 1}</td>
                        {fields.map((k) => (
                          <td key={k} className="max-w-xs whitespace-pre-line px-2 py-1.5 text-slate-900">
                            {r[k] ?? <span className="text-slate-400">—</span>}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {rows.length > PREVIEW_ROWS && (
              <p className="text-slate-600">Showing the first {PREVIEW_ROWS} rows.</p>
            )}
          </div>
        )}

        {err && <p role="alert" className="mt-2 text-sm text-rose-700">{err}</p>}
        {result && (
          <div className="mt-3 rounded bg-emerald-50 p-3 text-sm text-emerald-900">
            Imported {result.created} items, skipped {result.skipped}. Created {result.categories_created} categories
            and {result.subcategories_created} subcategories.
            {result.unmatched_custodians.length > 0 && (
              <p className="mt-1 text-amber-800">
                No person on this project matched: {result.unmatched_custodians.join(", ")}. Those items are unassigned.
              </p>
            )}
          </div>
        )}

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded border border-slate-300 px-4 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            {result ? "Close" : "Cancel"}
          </button>
          {!result && (
            <button
              type="button"
              onClick={run}
              disabled={busy || rows.length === 0}
              className="rounded bg-slate-800 px-4 py-1.5 text-sm text-white hover:bg-slate-900 disabled:opacity-60"
            >
              {busy ? "Importing…" : `Import ${rows.length} item${rows.length === 1 ? "" : "s"}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
