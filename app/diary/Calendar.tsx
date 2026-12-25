// app/diary/Calendar.tsx
"use client";

import { memo } from "react";
import Icon from "./Icon";
import { isDate, iso, longDate, monthYear, toDate, today } from "./paper";

type Props = {
  date: string;
  month: string; // 2026-12
  marks: Record<string, number>;
  onMonth: (month: string) => void;
  onPick: (date: string) => void;
};

function Calendar({ date, month, marks, onMonth, onPick }: Props) {
  const first = toDate(`${month}-01`);
  const y = first.getFullYear();
  const m = first.getMonth();
  const count = new Date(y, m + 1, 0).getDate();
  const now = today();
  const go = (by: number) => onMonth(iso(new Date(y, m + by, 1)).slice(0, 7));

  return (
    <section className="dy-cal" aria-label="Calendar">
      <div className="dy-cal-head">
        <button type="button" className="dy-icon" aria-label="Previous month" onClick={() => go(-1)}>
          <Icon name="left" />
        </button>
        <h2>{monthYear(`${month}-01`)}</h2>
        <button type="button" className="dy-icon" aria-label="Next month" onClick={() => go(1)}>
          <Icon name="right" />
        </button>
      </div>
      <div className="dy-cal-grid">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
          <span key={d} className="dy-cal-wd">{d}</span>
        ))}
        {Array.from({ length: count }, (_, i) => {
          const day = `${month}-${String(i + 1).padStart(2, "0")}`;
          return (
            <button
              key={day}
              type="button"
              className="dy-cal-day"
              style={i === 0 ? { gridColumnStart: first.getDay() + 1 } : undefined}
              data-sunday={(first.getDay() + i) % 7 === 0 || undefined}
              data-today={day === now || undefined}
              data-written={!!marks[day] || undefined}
              aria-current={day === date ? "date" : undefined}
              aria-label={longDate(day) + (marks[day] ? ", written" : "")}
              onClick={() => onPick(day)}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
      <label className="dy-field">
        Go to date
        <input
          key={date}
          type="date"
          defaultValue={date}
          // typing a year passes through years like 0002, so wait for a sensible one
          onChange={(e) => {
            if (isDate(e.target.value) && e.target.value >= "1900") onPick(e.target.value);
          }}
        />
      </label>
    </section>
  );
}

export default memo(Calendar);
