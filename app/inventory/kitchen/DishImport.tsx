"use client";

/* app/inventory/kitchen/DishImport.tsx: paste dishes written by an AI, check
 * them, and save the ones that are fine. */
import { useCallback, useState } from "react";
import { getApiErrorMessage, unitText, type Item } from "../inventoryApi";
import { parseDishes, saveDish, type Dish, type ParsedDish } from "./kitchenApi";
import { Dialog, ErrorText, ghost, input, primary } from "./ui";

interface Props {
  projectId: number;
  pantry: Item[];
  dishes: Dish[];
  onSaved: (d: Dish) => void;
  onClose: () => void;
}

export default function DishImport({ projectId, pantry, dishes, onSaved, onClose }: Props) {
  const [text, setText] = useState("");
  const [parsed, setParsed] = useState<ParsedDish[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const close = useCallback(() => !busy && onClose(), [busy, onClose]);
  const good = parsed?.filter((p) => p.errors.length === 0) ?? [];

  function check() {
    setErr("");
    setParsed(null);
    try {
      setParsed(parseDishes(text, projectId, pantry, dishes));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn’t read this.");
    }
  }

  async function save() {
    setBusy(true);
    setErr("");
    const failed: ParsedDish[] = [];
    for (const p of good) {
      try {
        onSaved(await saveDish(p.input));
      } catch (e) {
        failed.push({ ...p, errors: [getApiErrorMessage(e, "Couldn’t save it.")] });
      }
    }
    setBusy(false);
    if (failed.length === 0) onClose();
    else setParsed(failed);
  }

  return (
    <Dialog title="Paste dishes" onClose={close}>
      <p className="mt-1 text-sm text-slate-600">
        Press Copy for AI on the page, paste that into any AI chat, then paste its reply here.
      </p>
      <textarea
        autoFocus
        aria-label="Dishes JSON"
        spellCheck={false}
        className={`${input} mt-3 h-44 w-full font-mono text-xs`}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setParsed(null);
        }}
      />
      <ErrorText>{err}</ErrorText>
      {parsed && (
        <ul className="mt-3 max-h-72 divide-y divide-slate-100 overflow-y-auto rounded border border-slate-200 text-sm">
          {parsed.map((p, n) => (
            <li key={n} className="px-3 py-2">
              <p className="font-medium text-slate-900">
                {p.input.name || "(no name)"}{" "}
                <span className="text-xs font-normal text-slate-600">for {p.input.servings}</span>
              </p>
              <p className="text-xs text-slate-600">
                {p.input.ingredients
                  .map((i) => `${i.name}${i.qty ? ` ${i.qty} ${unitText(i.unit)}` : ""}${i.item ? "" : " (not in inventory)"}`)
                  .join(", ")}
              </p>
              {p.errors.map((e, k) => (
                <p key={k} className="text-xs text-rose-700">
                  {e}
                </p>
              ))}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" disabled={busy} onClick={close} className={ghost}>
          Cancel
        </button>
        <button type="button" disabled={busy || !text.trim()} onClick={check} className={ghost}>
          Check
        </button>
        <button type="button" disabled={busy || good.length === 0} onClick={save} className={primary}>
          {busy ? "Saving…" : `Add ${good.length} dish${good.length === 1 ? "" : "es"}`}
        </button>
      </div>
    </Dialog>
  );
}
