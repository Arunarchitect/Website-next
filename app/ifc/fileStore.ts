// Hands an open IFC file from the viewer to the dashboard page and back (client-side
// navigation keeps it), so the model isn't downloaded again.
const FRESH_MS = 30_000; // a stored model is only handed over right after the click

let pending: { file: File; key: string; at: number } | null = null;

const keyOf = (model?: string | null, guest?: string | null) => (guest ? `guest:${guest}` : model ? `model:${model}` : "");

// Call it on the page that has the file open: which model it is comes from the address.
export const setPendingFile = (file: File | null) => {
  const q = new URLSearchParams(window.location.search);
  pending = file && { file, key: keyOf(q.get("model"), q.get("guest")), at: Date.now() };
};

// The handed-over file, or null when it is another model or was handed over a while ago
// (the model may have been replaced since).
export const takePendingFile = (model?: string | null, guest?: string | null, maxAge = FRESH_MS) =>
  pending && pending.key === keyOf(model, guest) && Date.now() - pending.at < maxAge ? pending.file : null;
