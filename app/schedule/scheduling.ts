// app/schedule/scheduling.ts
// Pure date + hierarchy helpers. No React, no DOM.
// Depends on calendar.ts for holiday-aware helpers.

import type { Sequence, Task } from "./data";
import {
  addWorkdays,
  countWorkdays,
  isHoliday,
  nextWorkday,
  prevWorkday,
  DAY,
  type WorkingCalendar,
} from "./calendar";

// ---------- date math (day numbers) ----------
export const toDay = (iso: string): number => {
  const [y, m, d] = iso.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY);
};
export const toISO = (day: number): string =>
  new Date(day * DAY).toISOString().slice(0, 10);
export const addDays = (iso: string, n: number): string =>
  toISO(toDay(iso) + n);
export const durationDays = (t: Task): number =>
  toDay(t.scheduleFinish) - toDay(t.scheduleStart) + 1;
export const todayISO = (): string => {
  const n = new Date();
  const p = (x: number) => String(x).padStart(2, "0");
  return `${n.getFullYear()}-${p(n.getMonth() + 1)}-${p(n.getDate())}`;
};

// ISO dates (YYYY-MM-DD) sort correctly as strings.
const minIso = (xs: string[]): string => xs.reduce((a, b) => (a < b ? a : b));
const maxIso = (xs: string[]): string => xs.reduce((a, b) => (a > b ? a : b));

// ---------- hierarchy ----------
export interface Row {
  task: Task;
  depth: number;
  hasChildren: boolean;
  wbs: string;
}

export function flatten(tasks: Task[], collapsed: Set<string>): Row[] {
  const out: Row[] = [];
  const walk = (parent: string | null, depth: number, prefix: string) => {
    tasks
      .filter((t) => t.parentId === parent)
      .forEach((t, i) => {
        const wbs = prefix ? `${prefix}.${i + 1}` : `${i + 1}`;
        const hasChildren = tasks.some((c) => c.parentId === t.id);
        out.push({ task: t, depth, hasChildren, wbs });
        if (hasChildren && !collapsed.has(t.id)) walk(t.id, depth + 1, wbs);
      });
  };
  walk(null, 0, "");
  return out;
}

export function descendantIds(tasks: Task[], id: string): Set<string> {
  const out = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const x = stack.pop()!;
    tasks.forEach((t) => {
      if (t.parentId === x && !out.has(t.id)) {
        out.add(t.id);
        stack.push(t.id);
      }
    });
  }
  return out;
}

export function ancestorIds(tasks: Task[], id: string): Set<string> {
  const out = new Set<string>();
  let cur: string | null | undefined = tasks.find((t) => t.id === id)?.parentId;
  while (cur && !out.has(cur)) {
    out.add(cur);
    const p: string = cur;
    cur = tasks.find((t) => t.id === p)?.parentId;
  }
  return out;
}

// Group (summary) tasks take dates + % from their children.
// Baseline: earliest child baseline start / latest child baseline finish.
// Actual:   earliest child actual start; actual finish only once EVERY child has finished.
export function rollup(tasks: Task[]): Task[] {
  const map = new Map(tasks.map((t) => [t.id, { ...t }]));
  const kids = new Map<string, string[]>();
  tasks.forEach((t) => {
    if (t.parentId)
      kids.set(t.parentId, [...(kids.get(t.parentId) ?? []), t.id]);
  });
  const visit = (id: string) => {
    const k = kids.get(id);
    if (!k) return;
    k.forEach(visit);
    const ch = k.map((c) => map.get(c)!);
    const s = Math.min(...ch.map((c) => toDay(c.scheduleStart)));
    const f = Math.max(...ch.map((c) => toDay(c.scheduleFinish)));
    const total = ch.reduce((a, c) => a + durationDays(c), 0);
    const done = ch.reduce((a, c) => a + durationDays(c) * c.completion, 0);
    const g = map.get(id)!;
    g.scheduleStart = toISO(s);
    g.scheduleFinish = toISO(f);
    g.completion = total > 0 ? Math.round(done / total) : 0;
    g.isMilestone = false;

    const bStarts = ch
      .map((c) => c.baselineStart)
      .filter((x): x is string => !!x);
    const bFins = ch
      .map((c) => c.baselineFinish)
      .filter((x): x is string => !!x);
    g.baselineStart = bStarts.length ? minIso(bStarts) : null;
    g.baselineFinish = bFins.length ? maxIso(bFins) : null;

    const aStarts = ch
      .map((c) => c.actualStart)
      .filter((x): x is string => !!x);
    const aFins = ch.map((c) => c.actualFinish).filter((x): x is string => !!x);
    g.actualStart = aStarts.length ? minIso(aStarts) : null;
    g.actualFinish = aFins.length === ch.length ? maxIso(aFins) : null;
  };
  tasks
    .filter((t) => !t.parentId || !map.has(t.parentId))
    .forEach((t) => visit(t.id));
  return tasks.map((t) => map.get(t.id)!);
}

// ---------- baseline / actual ----------
/** Freeze the current dates as the baseline (overwrites any existing baseline). */
export function setBaseline(tasks: Task[]): Task[] {
  return tasks.map((t) => ({
    ...t,
    baselineStart: t.scheduleStart,
    baselineFinish: t.scheduleFinish,
  }));
}

/**
 * Finish variance in days against the baseline. Positive = late, negative = early.
 * Uses the actual finish once the task is done, otherwise the current forecast.
 * Returns null when there is no baseline.
 */
export function finishVariance(t: Task): number | null {
  if (!t.baselineFinish) return null;
  const end = t.actualFinish ?? t.scheduleFinish;
  return toDay(end) - toDay(t.baselineFinish);
}

/**
 * Set completion and keep the actual dates in step:
 *  - first time % goes above 0   -> actualStart = today (if empty)
 *  - reaches 100                 -> actualFinish = today (if empty), actualStart filled if missing
 *  - drops below 100             -> actualFinish cleared
 *  - back to 0                   -> actualStart and actualFinish cleared
 * actualFinish is never earlier than actualStart.
 */
export function applyProgress(
  t: Task,
  completion: number,
  today: string,
): Task {
  const c = Math.max(0, Math.min(100, completion));
  let actualStart = t.actualStart ?? null;
  let actualFinish = t.actualFinish ?? null;

  if (c === 0) {
    actualStart = null;
    actualFinish = null;
  } else {
    if (!actualStart) actualStart = today;
    if (c >= 100) {
      if (!actualFinish)
        actualFinish = today > actualStart ? today : actualStart;
    } else {
      actualFinish = null;
    }
  }
  return { ...t, completion: c, actualStart, actualFinish };
}

/**
 * Completion rule: a task can only be 100% when every predecessor is 100%.
 * Returns an error message when the change is not allowed, else null.
 *  - going to 100%  -> blocked if any predecessor is below 100%
 *  - dropping below 100% -> blocked if any successor is already 100%
 */
export function completionBlocker(
  id: string,
  pct: number,
  tasks: Task[],
  seqs: Sequence[],
  cal?: WorkingCalendar,
): string | null {
  if (pct < 100) return null; // lowering is allowed; successors are reopened instead

  const byId = new Map(tasks.map((t) => [t.id, t]));
  const names = (list: (Task | undefined)[]) =>
    [
      ...new Set(list.filter((t): t is Task => !!t).map((t) => `"${t.name}"`)),
    ].join(", ");

  const open = seqs
    .filter((s) => s.relatedTask === id)
    .map((s) => byId.get(s.relatingTask))
    .filter((p) => p && p.completion < 100);
  if (open.length) {
    return `Can't mark 100%: predecessor ${names(open)} is not 100% yet.`;
  }

  // Predecessor finished today (or later) -> this task can only finish after it.
  const floor = earliestCompletionDate(id, byId, seqs, cal);
  if (floor && floor > todayISO()) {
    return `Can't mark 100% yet: its predecessor finishes too recently. Earliest completion is ${floor}.`;
  }
  return null;
}

/**
 * Reopen every successor (direct and downstream) of `id` that is at 100%:
 * completion -> 0, actual start and finish cleared. They become unlocked, so
 * the next schedule pass places them after their predecessor.
 * Returns the updated tasks and the ids that were reopened.
 */
export function reopenDownstream(
  tasks: Task[],
  seqs: Sequence[],
  id: string,
): { tasks: Task[]; reopened: string[] } {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const reopened = new Set<string>();
  const seen = new Set<string>([id]);
  const stack = [id];

  while (stack.length) {
    const cur = stack.pop()!;
    for (const s of seqs) {
      if (s.relatingTask !== cur) continue;
      const nxt = s.relatedTask;
      if (seen.has(nxt)) continue;
      seen.add(nxt);
      stack.push(nxt); // keep walking so the whole chain is checked
      const t = byId.get(nxt);
      if (t && t.completion >= 100) reopened.add(nxt);
    }
  }

  if (!reopened.size) return { tasks, reopened: [] };
  return {
    tasks: tasks.map((t) =>
      reopened.has(t.id)
        ? { ...t, completion: 0, actualStart: null, actualFinish: null }
        : t,
    ),
    reopened: [...reopened],
  };
}

// ---------- dependencies ----------
/** Started or finished tasks are never moved by auto-schedule. */
const isLocked = (t: Task): boolean =>
  !!t.actualStart ||
  !!t.actualFinish ||
  t.completion > 0 ||
  !!t.fixedStart ||
  !!t.fixedFinish;

export const isFinished = (t: Task): boolean =>
  t.completion >= 100 || !!t.actualFinish;

/**
 * Which calendar applies to this task. undefined = plain calendar days.
 * Finished tasks are history; CONTINUOUS tasks (curing) run through holidays.
 */
export function calendarFor(
  t: Task,
  cal?: WorkingCalendar,
): WorkingCalendar | undefined {
  if (!cal) return undefined;
  if (isFinished(t)) return undefined;
  if (t.calendarMode === "CONTINUOUS") return undefined;
  return cal;
}

/** Has real progress but is not finished. */
const isInProgress = (t: Task): boolean =>
  !isFinished(t) && (t.completion > 0 || !!t.actualStart);

// Prefer real dates over planned dates when a predecessor has them.
const effStart = (t: Task): string => t.actualStart ?? t.scheduleStart;
const effFinish = (t: Task): string => t.actualFinish ?? t.scheduleFinish;

/**
 * Earliest date a task can be COMPLETED, given its predecessors
 * (FS: day after pred finish + lag; SS: pred start + lag;
 *  FF: pred finish + lag; SF: pred start + lag).
 * Returns null when it has no predecessors.
 */
export function earliestCompletionDate(
  id: string,
  byId: Map<string, Task>,
  seqs: Sequence[],
  cal?: WorkingCalendar,
): string | null {
  let best: number | null = null;
  for (const s of seqs) {
    if (s.relatedTask !== id) continue;
    const p = byId.get(s.relatingTask);
    if (!p) continue;
    const ps = toDay(effStart(p));
    const pf = toDay(effFinish(p));
    let d: number;
    switch (s.sequenceType) {
      case "START_START":
        d = ps + s.lagDays;
        break;
      case "FINISH_FINISH":
        d = pf + s.lagDays;
        break;
      case "START_FINISH":
        d = ps + s.lagDays;
        break;
      case "FINISH_START":
      default:
        d = pf + 1 + s.lagDays;
        break;
    }
    if (best === null || d > best) best = d;
  }
  if (best === null) return null;
  const iso = toISO(best);
  return cal ? nextWorkday(iso, cal) : iso;
}

/** Fixed tasks whose predecessor links demand a later date than the fixed one. */
export function fixedConflicts(
  tasks: Task[],
  seqs: Sequence[],
): { id: string; name: string; message: string }[] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const parents = new Set(
    tasks.map((t) => t.parentId).filter((x): x is string => !!x),
  );
  const out: { id: string; name: string; message: string }[] = [];
  for (const s of seqs) {
    const p = byId.get(s.relatingTask);
    const q = byId.get(s.relatedTask);
    if (!p || !q || parents.has(p.id) || parents.has(q.id)) continue;
    if (!(q.fixedStart || q.fixedFinish) || isFinished(q)) continue;
    const ps = toDay(effStart(p));
    const pf = toDay(effFinish(p));
    const qs = toDay(q.scheduleStart);
    const qf = toDay(q.scheduleFinish);
    const bad =
      s.sequenceType === "FINISH_START"
        ? qs < pf + 1 + s.lagDays
        : s.sequenceType === "START_START"
          ? qs < ps + s.lagDays
          : s.sequenceType === "FINISH_FINISH"
            ? qf < pf + s.lagDays
            : qf < ps + s.lagDays;
    if (bad) {
      out.push({
        id: q.id,
        name: q.name,
        message: `"${p.name}" (${s.sequenceType.replace("_", "→")}, lag ${s.lagDays}) needs a later date than the fixed date of "${q.name}".`,
      });
    }
  }
  return out;
}

/**
 * Tasks at 100% are normalised so nothing "completed" sits in the future,
 * and so their PLANNED dates always equal their ACTUAL dates:
 *  - actualFinish: filled if missing (planned finish if <= today, else today),
 *    and clamped to today if it is later.
 *  - actualStart: filled if missing (planned start, never after actualFinish),
 *    and pulled back to actualFinish if it is later.
 *  - planned start/finish: set to the actual start/finish (history is truth).
 * Group rows are skipped (they roll up from their children).
 */
function finalizeCompleted(
  tasks: Task[],
  parents: Set<string>,
  today: string,
  cal?: WorkingCalendar,
): Task[] {
  return tasks.map((t) => {
    if (parents.has(t.id)) return t;

    if (t.completion < 100) {
      let u: Task = t;

      // Unfinished: no actual finish. 0% = not started, so no actual start.
      if (u.actualFinish) u = { ...u, actualFinish: null };
      if (u.completion <= 0 && u.actualStart) u = { ...u, actualStart: null };

      // "Started" in the future is invalid: use today if it has progress.
      if (u.actualStart && u.actualStart > today) {
        u = { ...u, actualStart: u.completion > 0 ? today : null };
      }

      if (u.isMilestone) return u;

      // Finished/continuous tasks use plain calendar days.
      const c = calendarFor(u, cal);

      // Started, not finished: planned dates follow reality.
      if (u.actualStart) {
        const start = u.actualStart;
        let finish: string;
        if (c) {
          const wdur = Math.max(
            1,
            countWorkdays(u.scheduleStart, u.scheduleFinish, c),
          );
          finish = addWorkdays(nextWorkday(start, c), wdur - 1, c);
          if (finish < today) finish = nextWorkday(today, c);
        } else {
          const dur = toDay(u.scheduleFinish) - toDay(u.scheduleStart);
          finish = toISO(toDay(start) + Math.max(0, dur));
          if (finish < today) finish = today;
        }
        if (start === u.scheduleStart && finish === u.scheduleFinish) return u;
        return { ...u, scheduleStart: start, scheduleFinish: finish };
      }

      if (u.completion > 0 && u.scheduleFinish < today) {
        return { ...u, scheduleFinish: c ? nextWorkday(today, c) : today };
      }
      return u;
    }

    // ---- completed tasks: actual dates are the truth, nothing in the future ----
    let actualFinish =
      t.actualFinish ?? (t.scheduleFinish <= today ? t.scheduleFinish : today);
    if (actualFinish > today) actualFinish = today;

    let actualStart =
      t.actualStart ??
      (t.scheduleStart <= actualFinish ? t.scheduleStart : actualFinish);
    if (actualStart > actualFinish) actualStart = actualFinish;

    // Planned dates follow the actual dates for finished tasks.
    const scheduleStart = actualStart;
    const scheduleFinish = actualFinish;

    if (
      actualStart === t.actualStart &&
      actualFinish === t.actualFinish &&
      scheduleStart === t.scheduleStart &&
      scheduleFinish === t.scheduleFinish
    ) {
      return t;
    }
    return { ...t, actualStart, actualFinish, scheduleStart, scheduleFinish };
  });
}

/**
 * Order task ids so every predecessor comes before its successors (Kahn).
 * Only links between the given ids count. If the graph has a loop, the
 * leftover ids are appended so nothing is dropped.
 */
function topoOrder(ids: string[], seqs: Sequence[]): string[] {
  const idSet = new Set(ids);
  const indeg = new Map<string, number>(ids.map((id) => [id, 0]));
  const succ = new Map<string, string[]>();
  for (const s of seqs) {
    if (!idSet.has(s.relatingTask) || !idSet.has(s.relatedTask)) continue;
    indeg.set(s.relatedTask, (indeg.get(s.relatedTask) ?? 0) + 1);
    succ.set(s.relatingTask, [
      ...(succ.get(s.relatingTask) ?? []),
      s.relatedTask,
    ]);
  }
  const queue = ids.filter((id) => indeg.get(id) === 0);
  const order: string[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    order.push(id);
    for (const n of succ.get(id) ?? []) {
      const d = (indeg.get(n) ?? 1) - 1;
      indeg.set(n, d);
      if (d === 0) queue.push(n);
    }
  }
  if (order.length < ids.length) {
    for (const id of ids) if (!order.includes(id)) order.push(id);
  }
  return order;
}

/**
 * Auto-schedule (calendar days, ignores holidays).
 *
 * - Completed / started tasks and groups are never moved.
 * - Unfinished task with no predecessor -> anchor
 *   (anchor = later of: earliest start in the schedule, today).
 * - Unfinished task with predecessors -> latest date its links allow,
 *   but never earlier than the anchor.
 *
 * compress = true (default): tasks sit exactly at their earliest start.
 * compress = false: tasks are only pushed later, never pulled earlier.
 */
export function autoSchedule(
  tasks: Task[],
  seqs: Sequence[],
  compress = true,
): Task[] {
  const parents = new Set(
    tasks.map((t) => t.parentId).filter((x): x is string => !!x),
  );
  const today = todayISO();
  tasks = finalizeCompleted(tasks, parents, today);

  const leaves = tasks.filter((t) => !parents.has(t.id));
  if (!leaves.length) return rollup(tasks);

  const earliest = Math.min(...leaves.map((t) => toDay(t.scheduleStart)));
  const anchor = Math.max(earliest, toDay(today));
  const map = new Map(tasks.map((t) => [t.id, t]));

  for (const id of topoOrder(
    leaves.map((t) => t.id),
    seqs,
  )) {
    const q = map.get(id);
    if (!q || isLocked(q)) continue;
    const qs = toDay(q.scheduleStart);
    const dur = toDay(q.scheduleFinish) - qs;

    let target: number | null = null;
    for (const s of seqs) {
      if (s.relatedTask !== id) continue;
      const p = map.get(s.relatingTask);
      if (!p || parents.has(p.id)) continue;
      const ps = toDay(effStart(p));
      const pf = toDay(effFinish(p));
      let candidate: number;
      switch (s.sequenceType) {
        case "START_START":
          candidate = ps + s.lagDays;
          break;
        case "FINISH_FINISH":
          candidate = pf + s.lagDays - dur;
          break;
        case "START_FINISH":
          candidate = ps + s.lagDays - dur;
          break;
        case "FINISH_START":
        default:
          candidate = pf + 1 + s.lagDays;
          break;
      }
      if (target === null || candidate > target) target = candidate;
    }

    // No predecessor -> anchor. Has predecessor -> never before anchor.
    target = target === null ? anchor : Math.max(target, anchor);
    if (!compress) target = Math.max(target, qs);

    if (target !== qs) {
      map.set(id, {
        ...q,
        scheduleStart: toISO(target),
        scheduleFinish: toISO(target + dur),
      });
    }
  }
  return rollup(tasks.map((t) => map.get(t.id)!));
}

/**
 * Working-day variant of autoSchedule (holiday aware).
 *
 * Same rules as above, plus:
 *  - every start snaps FORWARD to the next working day (weekly off days,
 *    holidays and shutdown ranges are skipped), even for 1-day tasks;
 *  - every task keeps its length in WORKING days, so a task that crosses a
 *    holiday is stretched over it (Mon-Wed with a Tue holiday -> Mon-Thu);
 *  - tasks that are not moved by links are still re-snapped, so nothing is
 *    left sitting on a holiday;
 *  - FINISHED tasks are history: they are never moved, snapped or reopened,
 *    even when their links contradict their actual dates. They still act as
 *    predecessors using their real dates.
 */
export function autoScheduleWorkdays(
  tasks: Task[],
  seqs: Sequence[],
  cal: WorkingCalendar,
  compress = true,
): Task[] {
  const parents = new Set(
    tasks.map((t) => t.parentId).filter((x): x is string => !!x),
  );
  const today = todayISO();
  tasks = finalizeCompleted(tasks, parents, today, cal);

  const leaves = tasks.filter((t) => !parents.has(t.id));
  if (!leaves.length) return rollup(tasks);

  const earliest = Math.min(...leaves.map((t) => toDay(t.scheduleStart)));
  const anchor = toDay(
    nextWorkday(toISO(Math.max(earliest, toDay(today))), cal),
  );
  const map = new Map(tasks.map((t) => [t.id, t]));

  for (const id of topoOrder(
    leaves.map((t) => t.id),
    seqs,
  )) {
    const q = map.get(id);
    if (!q) continue;

    // Finished = history. Never moved, never reopened, links ignored.
    if (isFinished(q)) continue;

    // CONTINUOUS (curing etc.): calendar days, no snapping. Successors still
    // snap forward to the next working day.
    const cont = calendarFor(q, cal) === undefined;
    const inProgress = isInProgress(q);
    const qs = toDay(q.scheduleStart);
    const wdur = cont
      ? Math.max(1, durationDays(q))
      : Math.max(1, countWorkdays(q.scheduleStart, q.scheduleFinish, cal));

    // ── FIXED dates: never pulled by links ──────────────────────────────
    if (q.fixedStart || q.fixedFinish) {
      if (inProgress) continue; // actual dates win; finalizeCompleted handled it
      if (q.fixedStart && q.fixedFinish) continue;

      let start = q.scheduleStart;
      let finish = q.scheduleFinish;

      if (q.fixedStart) {
        // start pinned, duration drives finish
        finish = cont
          ? toISO(toDay(start) + wdur - 1)
          : addWorkdays(nextWorkday(start, cal), wdur - 1, cal);
      } else {
        // finish pinned (deadline), duration drives start
        if (cont) {
          start = toISO(toDay(finish) - (wdur - 1));
        } else {
          let d = prevWorkday(finish, cal);
          for (let i = 0; i < wdur - 1; i++)
            d = prevWorkday(toISO(toDay(d) - 1), cal);
          start = d;
        }
      }
      if (start !== q.scheduleStart || finish !== q.scheduleFinish) {
        map.set(id, { ...q, scheduleStart: start, scheduleFinish: finish });
      }
      continue;
    }

    let target: number | null = null;
    for (const s of seqs) {
      if (s.relatedTask !== id) continue;
      const p = map.get(s.relatingTask);
      if (!p || parents.has(p.id)) continue;
      const ps = toDay(effStart(p));
      const pf = toDay(effFinish(p));
      let earliestDay: number;
      switch (s.sequenceType) {
        case "START_START":
          earliestDay = ps + s.lagDays;
          break;
        case "FINISH_FINISH":
        case "START_FINISH": {
          const anchorDay = s.sequenceType === "FINISH_FINISH" ? pf : ps;
          if (cont) {
            earliestDay = anchorDay + s.lagDays - (wdur - 1);
            break;
          }
          let d = nextWorkday(toISO(anchorDay + s.lagDays), cal);
          for (let i = 0; i < wdur - 1; i++)
            d = prevWorkday(toISO(toDay(d) - 1), cal);
          earliestDay = toDay(d);
          break;
        }
        case "FINISH_START":
        default:
          earliestDay = pf + 1 + s.lagDays;
          break;
      }
      if (target === null || earliestDay > target) target = earliestDay;
    }

    let startDay: number;
    if (inProgress) {
      if (target === null) continue;
      startDay = Math.max(target, qs);
    } else {
      startDay = target === null ? anchor : Math.max(target, anchor);
      if (!compress) startDay = Math.max(startDay, qs);
    }

    const start = cont ? toISO(startDay) : nextWorkday(toISO(startDay), cal);
    const finish = cont
      ? toISO(toDay(start) + wdur - 1)
      : addWorkdays(start, wdur - 1, cal);

    if (start !== q.scheduleStart || finish !== q.scheduleFinish) {
      map.set(id, { ...q, scheduleStart: start, scheduleFinish: finish });
    }
  }
  return rollup(tasks.map((t) => map.get(t.id)!));
}

// Would adding predecessor -> successor create a loop?
export function wouldCycle(
  seqs: Sequence[],
  predecessor: string,
  successor: string,
): boolean {
  if (predecessor === successor) return true;
  const stack = [successor];
  const seen = new Set<string>();
  while (stack.length) {
    const id = stack.pop()!;
    if (id === predecessor) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    seqs.forEach((s) => {
      if (s.relatingTask === id) stack.push(s.relatedTask);
    });
  }
  return false;
}

export interface RemovedLink {
  seq: Sequence;
  reason: string;
}

/**
 * Single source of truth for link validity. Removes links that:
 *  - point to a missing task
 *  - are self links
 *  - touch a group (a task with children), including parent<->child
 *  - are duplicates
 *  - would close a cycle
 * Returns the SAME array when nothing was removed.
 */
export function sanitizeLinks(
  tasks: Task[],
  seqs: Sequence[],
): { sequences: Sequence[]; removed: RemovedLink[] } {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const groups = new Set(
    tasks.map((t) => t.parentId).filter((x): x is string => !!x),
  );
  const name = (id: string) => `"${byId.get(id)?.name ?? id}"`;

  const kept: Sequence[] = [];
  const removed: RemovedLink[] = [];
  const pairs = new Set<string>();

  for (const s of seqs) {
    const a = s.relatingTask;
    const b = s.relatedTask;
    let reason: string | null = null;

    if (!byId.has(a) || !byId.has(b)) {
      reason = "a linked task no longer exists";
    } else if (a === b) {
      reason = `${name(a)} is linked to itself`;
    } else if (groups.has(a) || groups.has(b)) {
      const g = groups.has(a) ? a : b;
      reason = `${name(g)} is a group; link its activities instead`;
    } else if (pairs.has(`${a}>${b}`)) {
      reason = `duplicate link ${name(a)} → ${name(b)}`;
    } else if (wouldCycle(kept, a, b)) {
      reason = `circular link ${name(a)} → ${name(b)}`;
    }

    if (reason) {
      removed.push({ seq: s, reason });
      continue;
    }
    pairs.add(`${a}>${b}`);
    kept.push(s);
  }
  return { sequences: removed.length ? kept : seqs, removed };
}
// ---------- duration (calendar-day) ----------
/**
 * Change a task's duration by shifting its finish date.
 * Start date is preserved; finish = start + newDays - 1 (inclusive).
 * newDays is clamped to a minimum of 1.
 */
export function setDuration(task: Task, newDays: number): Task {
  const days = Math.max(1, Math.round(newDays));
  if (task.fixedStart && task.fixedFinish) return task; // derived from dates
  if (task.fixedFinish && !task.fixedStart) {
    return {
      ...task,
      scheduleStart: toISO(toDay(task.scheduleFinish) - (days - 1)),
    };
  }
  const startDay = toDay(task.scheduleStart);
  return { ...task, scheduleFinish: toISO(startDay + days - 1) };
}

export function setDurationWithCalendar(
  task: Task,
  newDays: number,
  cal?: WorkingCalendar,
): Task {
  const days = Math.max(1, Math.round(newDays));
  if (task.fixedStart && task.fixedFinish) return task;
  const c = calendarFor(task, cal);

  if (task.fixedFinish && !task.fixedStart) {
    if (!c) {
      return {
        ...task,
        scheduleStart: toISO(toDay(task.scheduleFinish) - (days - 1)),
      };
    }
    const finish = prevWorkday(task.scheduleFinish, c);
    let d = finish;
    for (let i = 0; i < days - 1; i++) d = prevWorkday(toISO(toDay(d) - 1), c);
    return { ...task, scheduleStart: d, scheduleFinish: finish };
  }

  if (!c) {
    const startDay = toDay(task.scheduleStart);
    return { ...task, scheduleFinish: toISO(startDay + days - 1) };
  }
  const start = task.fixedStart
    ? task.scheduleStart
    : nextWorkday(task.scheduleStart, c);
  const finish = addWorkdays(nextWorkday(start, c), days - 1, c);
  return { ...task, scheduleStart: start, scheduleFinish: finish };
}

// ---------- duration (working-day) ----------
export function durationWorkdays(task: Task, cal?: WorkingCalendar): number {
  const c = calendarFor(task, cal);
  if (!c) return durationDays(task);
  return Math.max(1, countWorkdays(task.scheduleStart, task.scheduleFinish, c));
}

/** True if the task's span touches any holiday. Useful for warnings. */
export function hasHolidayInside(task: Task, cal: WorkingCalendar): boolean {
  const s = toDay(task.scheduleStart);
  const f = toDay(task.scheduleFinish);
  for (let d = s; d <= f; d++) if (isHoliday(d, cal)) return true;
  return false;
}

// ---------- snap an inclusive range to working days ----------
/**
 * Snap [startISO, finishISO] to a working-day-only range:
 *   - start snaps FORWARD to the next workday ≥ startISO
 *   - finish snaps BACKWARD to the previous workday ≤ finishISO
 *   - if the snapped finish ends up before the snapped start, it becomes
 *     the snapped start (a 1-working-day task)
 *
 * Callers in calendar mode should NOT use this.
 */
export function snapRangeToWorkdays(
  startISO: string,
  finishISO: string,
  cal: WorkingCalendar,
): { start: string; finish: string } {
  const start = nextWorkday(startISO, cal);
  let finish = prevWorkday(finishISO, cal);
  if (finish < start) finish = start;
  return { start, finish };
}

/** ISO-8601 week number for a date (used for Gantt week labels). */
export function isoWeek(date: Date): number {
  const d = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / DAY + 1) / 7);
}

// ---------- sorting ----------
export type SortKey = "start" | "finish" | "name" | "duration" | "completion";

/** Shared comparator for sortTasks / sortLeafTasks (uses rolled-up dates). */
function compareTasks(
  rolled: Map<string, Task>,
  a: Task,
  b: Task,
  key: SortKey,
): number {
  const ra = rolled.get(a.id) ?? a;
  const rb = rolled.get(b.id) ?? b;
  switch (key) {
    case "name":
      return a.name.localeCompare(b.name, undefined, {
        numeric: true,
        sensitivity: "base",
      });
    case "finish":
      return toDay(ra.scheduleFinish) - toDay(rb.scheduleFinish);
    case "duration":
      return durationDays(ra) - durationDays(rb);
    case "completion":
      return ra.completion - rb.completion;
    case "start":
    default:
      return (
        toDay(ra.scheduleStart) - toDay(rb.scheduleStart) ||
        toDay(ra.scheduleFinish) - toDay(rb.scheduleFinish)
      );
  }
}

/**
 * Reorder the children of one group (parentId = null for top level).
 * Uses the rolled-up dates so sub-groups sort by their derived dates.
 * deep = true also sorts every sub-group below it.
 * Stable: ties keep their current order.
 *
 * Row order in the Gantt/table comes from the order of the `tasks` array
 * (flatten filters by parentId), so sorting = reordering the siblings'
 * slots inside that array. The new order is therefore saved with the schedule.
 */
export function sortTasks(
  tasks: Task[],
  rolled: Task[],
  parentId: string | null,
  key: SortKey,
  dir: "asc" | "desc" = "asc",
  deep = false,
): Task[] {
  const r = new Map(rolled.map((t) => [t.id, t]));
  const sign = dir === "asc" ? 1 : -1;

  // Which groups (parent ids) get their children sorted.
  const groups = new Set<string | null>([parentId]);
  if (deep) {
    const stack: (string | null)[] = [parentId];
    while (stack.length) {
      const p = stack.pop()!;
      for (const t of tasks) {
        if ((t.parentId ?? null) === p && !groups.has(t.id)) {
          if (tasks.some((c) => c.parentId === t.id)) {
            groups.add(t.id);
            stack.push(t.id);
          }
        }
      }
    }
  }

  const out = [...tasks];
  for (const g of groups) {
    const slots: number[] = [];
    const sibs: Task[] = [];
    tasks.forEach((t, i) => {
      if ((t.parentId ?? null) === g) {
        slots.push(i);
        sibs.push(t);
      }
    });
    // Array.prototype.sort is stable, so ties keep their current order.
    const sorted = [...sibs].sort((a, b) => sign * compareTasks(r, a, b, key));
    slots.forEach((slot, i) => (out[slot] = sorted[i]));
  }
  return out;
}

/**
 * Sort ONLY the leaf (end) tasks, inside every group, without touching any
 * group row or the top level:
 *  - top-level rows (phases) keep their order;
 *  - group rows keep their position inside their parent;
 *  - leaf activities are re-sorted among themselves inside each group.
 *
 * Useful when phases must stay in a fixed order but the activities inside
 * them should be ordered by start date etc.
 */
export function sortLeafTasks(
  tasks: Task[],
  rolled: Task[],
  key: SortKey,
  dir: "asc" | "desc" = "asc",
): Task[] {
  const r = new Map(rolled.map((t) => [t.id, t]));
  const hasKids = new Set(
    tasks.map((t) => t.parentId).filter((x): x is string => !!x),
  );
  const sign = dir === "asc" ? 1 : -1;

  // Every parent group in the tree. The top level (null) is skipped on
  // purpose so no root-level row ever moves in this mode.
  const groups = new Set<string>();
  tasks.forEach((t) => {
    if (t.parentId) groups.add(t.parentId);
  });

  const out = [...tasks];
  for (const g of groups) {
    const slots: number[] = [];
    const leaves: Task[] = [];
    tasks.forEach((t, i) => {
      if (t.parentId === g && !hasKids.has(t.id)) {
        slots.push(i);
        leaves.push(t);
      }
    });
    if (leaves.length < 2) continue;
    const sorted = [...leaves].sort(
      (a, b) => sign * compareTasks(r, a, b, key),
    );
    slots.forEach((slot, i) => {
      out[slot] = sorted[i];
    });
  }
  return out;
}

/**
 * Move a task one position up or down among its siblings (manual ordering).
 * Display order comes from the order of the `tasks` array (flatten walks it
 * filtered by parentId), so swapping with the adjacent sibling in the array
 * is enough. No-op when there is no sibling in that direction. Works for
 * group rows as well as activities. The new order is saved with the schedule
 * and is undoable (Ctrl+Z).
 */
export function moveTaskWithinSiblings(
  tasks: Task[],
  id: string,
  dir: "up" | "down",
): Task[] {
  const idx = tasks.findIndex((t) => t.id === id);
  if (idx < 0) return tasks;
  const parent = tasks[idx].parentId ?? null;

  let swapIdx = -1;
  if (dir === "up") {
    for (let i = idx - 1; i >= 0; i--) {
      if ((tasks[i].parentId ?? null) === parent) {
        swapIdx = i;
        break;
      }
    }
  } else {
    for (let i = idx + 1; i < tasks.length; i++) {
      if ((tasks[i].parentId ?? null) === parent) {
        swapIdx = i;
        break;
      }
    }
  }
  if (swapIdx < 0) return tasks;

  const out = [...tasks];
  const tmp = out[idx];
  out[idx] = out[swapIdx];
  out[swapIdx] = tmp;
  return out;
}
