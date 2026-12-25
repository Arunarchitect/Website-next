// app/diary/Items.tsx - what floats on the page: a picture or a text box
"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { getImage, type Sticker, type TextBox } from "./api";
import Box, { type Live } from "./Box";
import { FONT, LINE, LINES, MARGIN, PAPER_W, TOP, clamp, round } from "./paper";

type Common = {
  scale: number;
  enabled: boolean;
  selected: boolean;
  onSelect: () => void;
  onLeave: () => void;
  onRemove: () => void;
};

// ── pictures ────────────────────────────────────────────────────────────────
function useImage(id: string) {
  const [image, setImage] = useState<{ url?: string; failed?: boolean }>({});
  useEffect(() => {
    let url: string | undefined;
    let gone = false;
    const load = () => {
      window.removeEventListener("online", load);
      getImage(id).then(
        (blob) => {
          if (gone) return;
          url = URL.createObjectURL(blob);
          setImage({ url });
        },
        () => {
          if (gone) return;
          setImage({ failed: true });
          window.addEventListener("online", load);
        },
      );
    };
    load();
    return () => {
      gone = true;
      window.removeEventListener("online", load);
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);
  return image;
}

export function Picture({ item, onChange, ...rest }: Common & { item: Sticker; onChange: (s: Sticker) => void }) {
  const { url, failed } = useImage(item.image);
  return (
    <Box
      {...rest}
      name="Picture"
      kind="picture"
      place={item}
      limits={[50, PAPER_W * 1.2]}
      onMove={({ x, y, w, h, r }) => onChange({ ...item, x, y, w, h: h!, r })}
    >
      {() =>
        url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt="" draggable={false} />
        ) : (
          <span className="dy-pic-wait">{failed ? "Picture not available" : "Loading picture"}</span>
        )
      }
    </Box>
  );
}

// ── text boxes ──────────────────────────────────────────────────────────────
/** Puts a text box on the ruled lines: straight, same size as the page's writing. */
export function onLines<T extends { x: number; y: number; r: number }>(p: T): T {
  const row = clamp(Math.round((p.y - TOP) / LINE), 0, LINES - 1);
  return { ...p, y: TOP + row * LINE, x: Math.abs(p.x - MARGIN) < 10 ? MARGIN : p.x, r: 0 };
}

type FloatingTextProps = Common & {
  item: TextBox;
  editing: boolean;
  onEdit: () => void;
  onDone: () => void;
  onType: (t: string) => void;
  onChange: (t: TextBox) => void;
};

export function FloatingText({ item, editing, onEdit, onDone, onType, onChange, ...rest }: FloatingTextProps) {
  const field = useRef<HTMLTextAreaElement>(null);

  // straight after the press, while a phone still allows opening the keyboard
  useLayoutEffect(() => {
    if (!editing) return;
    const el = field.current!;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, [editing]);

  return (
    <Box
      {...rest}
      name={`Text: ${item.t.slice(0, 60)}`}
      kind="text"
      place={{ x: item.x, y: item.y, w: item.w, r: item.r }}
      editing={editing}
      corner={!item.line}
      limits={[70, PAPER_W * 1.2]}
      settle={item.line ? onLines : undefined}
      onOpen={onEdit}
      onMove={({ x, y, w, r, k }: Live) => onChange({ ...item, x, y, w, r, s: round(clamp(item.s * k, 8, 120)) })}
    >
      {({ k }) => {
        const size = item.line ? FONT : clamp(item.s * k, 8, 120);
        return (
          <div className="dy-words" style={{ color: item.c, fontSize: size, lineHeight: `${(size * LINE) / FONT}px` }}>
            {/* gives the box its height; the field lies exactly on top of it */}
            <div aria-hidden={editing || undefined} style={editing ? { visibility: "hidden" } : undefined}>
              {item.t + "\u200b"}
            </div>
            {editing && (
              <textarea
                ref={field}
                aria-label="Text box"
                value={item.t}
                onChange={(e) => onType(e.target.value)}
                onBlur={onDone}
                onKeyDown={(e) => { if (e.key === "Escape") e.currentTarget.blur(); }}
              />
            )}
          </div>
        );
      }}
    </Box>
  );
}
