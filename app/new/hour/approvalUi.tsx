"use client";
import { useState, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from "react";

export const panel: CSSProperties = {
  background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.07)", borderRadius: 12,
  padding: "12px 14px", display: "flex", flexDirection: "column", gap: 10,
  fontFamily: "'DM Sans',sans-serif", color: "#f1f5f9", fontSize: 12.5,
};
export const field: CSSProperties = {
  background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 7,
  padding: "7px 10px", fontSize: 12, color: "#f1f5f9", fontFamily: "'DM Sans',sans-serif", colorScheme: "dark",
};
export const muted: CSSProperties = { color: "#94a3b8", fontSize: 11.5 };

export function Btn({ main, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { main?: boolean }) {
  return (
    <button type="button" {...props} style={{
      padding: "7px 13px", borderRadius: 8, fontSize: 12, fontWeight: 600, fontFamily: "'DM Sans',sans-serif",
      cursor: props.disabled ? "default" : "pointer", opacity: props.disabled ? 0.5 : 1,
      border: `1px solid ${main ? "#6366f1" : "rgba(255,255,255,0.14)"}`,
      background: main ? "#6366f1" : "rgba(255,255,255,0.04)", color: main ? "#fff" : "#cbd5e1",
    }} />
  );
}

/** A button that opens a one-line text box: the text is required. */
export function AskText({ label, placeholder, disabled, onSend }: {
  label: string; placeholder: string; disabled?: boolean; onSend: (text: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  if (!open) return <Btn disabled={disabled} onClick={() => setOpen(true)}>{label}</Btn>;
  return (
    <span style={{ display: "flex", gap: 8, flexWrap: "wrap", flex: "1 1 280px" }}>
      <input autoFocus value={text} onChange={(e) => setText(e.target.value)} maxLength={500} aria-label={placeholder}
        placeholder={placeholder} style={{ ...field, flex: "1 1 160px", minWidth: 0 }} />
      <Btn main disabled={disabled || !text.trim()} onClick={() => onSend(text)}>{label}</Btn>
      <Btn disabled={disabled} onClick={() => setOpen(false)}>Cancel</Btn>
    </span>
  );
}

/** A delete button that asks once more before doing it. */
export function DeleteBtn({ label = "Delete", question, disabled, onDelete }: {
  label?: string; question: string; disabled?: boolean; onDelete: () => void;
}) {
  const [sure, setSure] = useState(false);
  if (!sure) return <Btn disabled={disabled} onClick={() => setSure(true)}>{label}</Btn>;
  return (
    <span style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
      <span style={{ color: "#fbbf24" }}>{question}</span>
      <Btn main disabled={disabled} onClick={onDelete}>Yes, delete</Btn>
      <Btn disabled={disabled} onClick={() => setSure(false)}>No</Btn>
    </span>
  );
}

const TONES = { pending: ["#fbbf24", "Waiting"], approved: ["#34d399", "Approved"], returned: ["#f87171", "Sent back"] } as const;
export function Status({ value }: { value: keyof typeof TONES }) {
  const [color, text] = TONES[value];
  return <span style={{ color, border: `1px solid ${color}55`, borderRadius: 99, padding: "2px 9px", fontSize: 11, fontWeight: 600 }}>{text}</span>;
}

export const ErrorLine = ({ children }: { children: ReactNode }) =>
  children ? <div role="alert" style={{ color: "#f87171", fontSize: 12 }}>{children}</div> : null;
export const say = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");
