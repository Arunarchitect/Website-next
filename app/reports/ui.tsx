"use client";

/* Small UI kit for the reports pages (no extra dependencies). */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

// ── icons (24px grid, stroke) ────────────────────────────────────────────

const ICONS = {
  plus: "M12 5v14M5 12h14",
  trash: "M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6",
  "chevron-down": "m6 9 6 6 6-6",
  "chevron-right": "m9 6 6 6-6 6",
  "arrow-up": "M12 19V5M5 12l7-7 7 7",
  "arrow-down": "M12 5v14M19 12l-7 7-7-7",
  "arrow-left": "M19 12H5M12 19l-7-7 7-7",
  image: "M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M9 9.5h.01",
  sparkles: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 16v4M17 18h4",
  download: "M12 3v12M7 10l5 5 5-5M4 21h16",
  check: "M5 13l4 4L19 7",
  x: "M6 6l12 12M18 6L6 18",
  grip: "M9 6h.01M9 12h.01M9 18h.01M15 6h.01M15 12h.01M15 18h.01",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.3-4.3",
  copy: "M9 9h11v11H9zM5 15V4h11",
  pencil: "M4 20h4L20 8l-4-4L4 16zM13 7l4 4",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  users: "M9 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM2 20c0-3 3-5 7-5s7 2 7 5M16 4.3a4 4 0 0 1 0 7.4M18.5 15.3c2.2.7 3.5 2.3 3.5 4.7",
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="rp-icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === "grip" ? 3 : 2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={ICONS[name]} />
    </svg>
  );
}

export const Spinner = () => <span className="rp-spin" aria-hidden="true" />;

// ── toasts ───────────────────────────────────────────────────────────────

type Kind = "info" | "success" | "error";
type ToastItem = { id: number; msg: string; kind: Kind };
const ToastCtx = createContext<(msg: string, kind?: Kind) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const counter = useRef(0);

  const push = useCallback((msg: string, kind: Kind = "info") => {
    const id = ++counter.current;
    setItems((prev) => [...prev.slice(-2), { id, msg, kind }]);
    setTimeout(() => setItems((prev) => prev.filter((t) => t.id !== id)), kind === "error" ? 6000 : 3000);
  }, []);

  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="rp-toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`rp-toast rp-toast-${t.kind}`}>
            {t.kind === "success" && <Icon name="check" />}
            {t.msg}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ── modal ────────────────────────────────────────────────────────────────

export function Modal({
  title,
  onClose,
  children,
  footer,
  size = "md",
  busy = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: "md" | "lg";
  busy?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  return (
    <div
      className="rp-scrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className={`rp-modal rp-modal-${size}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="rp-modal-head">
          <h2>{title}</h2>
          <button className="rp-icon-btn" onClick={onClose} disabled={busy} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        {children}
        {footer && <div className="rp-modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

// ── dropdown menu ────────────────────────────────────────────────────────

export function Menu({
  label,
  icon,
  disabled,
  children,
}: {
  label: string;
  icon?: IconName;
  disabled?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="rp-menu" ref={ref}>
      <button
        className="rp-btn"
        onClick={() => setOpen((o) => !o)}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        {icon && <Icon name={icon} />}
        {label}
        <Icon name="chevron-down" size={14} />
      </button>
      {open && (
        <div className="rp-menu-pop rp-right" role="menu" onClick={() => setOpen(false)}>
          {children}
        </div>
      )}
    </div>
  );
}

// ── follows the OS colour scheme (global CSS does the same) ──────────────

export function useDark(): boolean {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    setDark(mq.matches);
    const on = (e: MediaQueryListEvent) => setDark(e.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return dark;
}