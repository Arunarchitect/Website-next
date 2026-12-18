'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { WorkoutFigure, hasFigure, type Gender } from './WorkoutFigure';

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type Mode = 'hold' | 'timed';
type Level = 'easy' | 'normal' | 'hard';

interface Exercise {
  id: string;
  name: string;
  area: string;
  mode: Mode;
  /** hold mode: seconds per rep hold */
  holdSec?: number;
  /** hold mode: reps per set */
  reps?: number;
  /** hold mode: relax seconds between reps */
  relaxSec?: number;
  /** timed mode: seconds per set (per side) */
  durationSec?: number;
  /** timed mode: what to do during the time */
  repsText?: string;
  sets: number;
  restSec: number;
  sides?: boolean;
  sideLabels?: [string, string];
  equipment?: string;
  steps: string[];
  cues: string[];
  avoid: string[];
  easier?: string;
  harder?: string;
}

interface Program {
  id: string;
  name: string;
  tag: string;
  desc: string;
  ids: string[];
}

type PhaseKind = 'ready' | 'work' | 'relax' | 'switch' | 'rest';

interface Phase {
  kind: PhaseKind;
  exId: string;
  set: number;
  sets: number;
  rep?: number;
  reps?: number;
  side?: string;
  duration: number;
}

interface Settings {
  prepSec: number;
  voice: boolean;
  beep: boolean;
  level: Level;
  gender: Gender;
  rate: number;
}

interface LogEntry {
  date: string;
  program: string;
  minutes: number;
  completed: boolean;
  painBefore: number;
  painAfter: number;
  notes: string;
}

interface Result {
  completed: boolean;
  stoppedForPain: boolean;
  elapsedSec: number;
  program: string;
}

/* ------------------------------------------------------------------ */
/* Exercise library                                                    */
/* ------------------------------------------------------------------ */

const EXERCISES: Exercise[] = [
  {
    id: 'breathing',
    name: 'Belly Breathing + Gentle Brace',
    area: 'Breathing / deep core',
    mode: 'hold',
    holdSec: 10,
    reps: 6,
    relaxSec: 4,
    sets: 1,
    restSec: 20,
    steps: [
      'Lie on your back, knees bent, feet flat on the floor.',
      'Place one hand on your belly, one on your chest.',
      'Breathe in through your nose so your belly and sides expand — chest stays quiet.',
      'Now gently tighten your stomach muscles (about 20–30% effort), as if bracing for a light poke.',
      'Keep breathing normally while holding the brace.',
    ],
    cues: ['Brace, don’t suck in', 'Breathe through the brace', 'Shoulders and jaw relaxed'],
    avoid: ['Holding your breath', 'Pushing your back hard into the floor'],
    harder: 'Do it sitting, then standing.',
  },
  {
    id: 'pelvic-tilt',
    name: 'Pelvic Tilt',
    area: 'Mobility / deep core',
    mode: 'hold',
    holdSec: 5,
    reps: 10,
    relaxSec: 2,
    sets: 1,
    restSec: 20,
    steps: [
      'Lie on your back, knees bent, feet hip-width apart.',
      'Tighten your lower stomach and gently flatten your lower back toward the floor by tilting the pelvis.',
      'Hold, breathing normally.',
      'Release back to a neutral curve.',
    ],
    cues: ['Small, gentle movement', 'Use your abs, not your legs'],
    avoid: ['Lifting your hips off the floor', 'Forcing into pain'],
  },
  {
    id: 'cat-camel',
    name: 'Cat–Camel',
    area: 'Warm-up / mobility',
    mode: 'timed',
    durationSec: 45,
    repsText: '6–8 slow cycles',
    sets: 1,
    restSec: 15,
    steps: [
      'Start on hands and knees: hands under shoulders, knees under hips.',
      'Slowly round your back up toward the ceiling, letting your head drop.',
      'Then slowly let your back sag down and lift your head slightly.',
      'Move smoothly between the two — this is motion, not a stretch.',
    ],
    cues: ['Slow and smooth', 'Stay in the comfortable range'],
    avoid: ['Pushing hard into the end of either position', 'Rushing'],
  },
  {
    id: 'curl-up',
    name: 'McGill Curl-Up',
    area: 'Front core',
    mode: 'hold',
    holdSec: 8,
    reps: 5,
    relaxSec: 3,
    sets: 2,
    restSec: 30,
    sides: true,
    sideLabels: ['Right knee bent', 'Left knee bent'],
    steps: [
      'Lie on your back. Bend one knee (foot flat), keep the other leg straight.',
      'Slide your hands, palms down, under the small of your back to keep its natural curve.',
      'Brace your abs gently.',
      'Lift your head and shoulders just a few centimetres off the floor as one unit — imagine your head resting on a scale.',
      'Hold, breathing, then lower slowly.',
      'Switch which knee is bent on the next set.',
    ],
    cues: ['Tiny lift — not a sit-up', 'Chin neutral, eyes to ceiling', 'Low back stays still'],
    avoid: ['Tucking chin to chest', 'Flattening or rounding your low back', 'Pulling on your neck'],
    easier: 'Just brace and lift your head only.',
    harder: 'Lift elbows slightly off the floor too.',
  },
  {
    id: 'side-plank-knees',
    name: 'Side Plank (Knees)',
    area: 'Side core',
    mode: 'hold',
    holdSec: 10,
    reps: 4,
    relaxSec: 4,
    sets: 1,
    restSec: 30,
    sides: true,
    sideLabels: ['Right elbow down', 'Left elbow down'],
    steps: [
      'Lie on your side, elbow directly under your shoulder, knees bent about 90°.',
      'Place your top hand on your opposite shoulder or hip.',
      'Brace and lift your hips so your body forms a straight line from head to knees.',
      'Hold, breathing, then lower gently.',
    ],
    cues: ['Hips forward, not piked back', 'Straight line head-to-knees', 'Keep breathing'],
    avoid: ['Hips sagging', 'Rolling forward or back', 'Shrugging into the shoulder'],
    easier: 'Lean against a wall on your forearm while standing.',
    harder: 'Straighten legs and lift from the feet.',
  },
  {
    id: 'bird-dog',
    name: 'Bird Dog',
    area: 'Back / glutes / stability',
    mode: 'hold',
    holdSec: 8,
    reps: 6,
    relaxSec: 3,
    sets: 1,
    restSec: 30,
    sides: true,
    sideLabels: ['Right arm + left leg', 'Left arm + right leg'],
    steps: [
      'Start on hands and knees: hands under shoulders, knees under hips, back neutral.',
      'Brace gently.',
      'Slowly reach one arm forward and the opposite leg back until both are level with your body.',
      'Hold, making a fist and pushing the heel back.',
      'Return slowly, touching down, then repeat.',
    ],
    cues: ['Keep hips level — imagine a cup of tea on your back', 'Reach long, not high'],
    avoid: ['Arching the low back', 'Lifting the leg too high', 'Twisting the hips'],
    easier: 'Move only the leg, or only the arm.',
    harder: 'Sweep elbow to knee under you between reps (no rounding).',
  },
  {
    id: 'dead-bug',
    name: 'Dead Bug',
    area: 'Front core / control',
    mode: 'hold',
    holdSec: 3,
    reps: 10,
    relaxSec: 2,
    sets: 2,
    restSec: 30,
    steps: [
      'Lie on your back, arms straight up toward the ceiling, hips and knees bent to 90°.',
      'Brace so your low back stays gently in contact with the floor.',
      'Slowly lower one arm overhead and the opposite leg toward the floor.',
      'Hold briefly, return, then alternate sides each rep.',
    ],
    cues: ['Slow is the point', 'Back stays still', 'Exhale as you lower'],
    avoid: ['Back arching off the floor', 'Going lower than you can control'],
    easier: 'Move only the legs, tapping heels down.',
    harder: 'Straighten the leg fully.',
  },
  {
    id: 'glute-bridge',
    name: 'Glute Bridge',
    area: 'Glutes / hips',
    mode: 'hold',
    holdSec: 5,
    reps: 10,
    relaxSec: 2,
    sets: 2,
    restSec: 30,
    steps: [
      'Lie on your back, knees bent, feet hip-width apart, close to your bottom.',
      'Brace your abs, then squeeze your glutes.',
      'Lift your hips until shoulders, hips and knees are in a line.',
      'Hold, then lower slowly.',
    ],
    cues: ['Squeeze glutes first, then lift', 'Push through heels'],
    avoid: ['Arching the low back at the top', 'Feeling it mainly in your back or hamstrings'],
    harder: 'Single-leg bridge.',
  },
  {
    id: 'plank-knees',
    name: 'Front Plank (Knees)',
    area: 'Front core',
    mode: 'hold',
    holdSec: 15,
    reps: 3,
    relaxSec: 10,
    sets: 1,
    restSec: 30,
    steps: [
      'Forearms on the floor, elbows under shoulders, knees down.',
      'Brace and squeeze your glutes.',
      'Hold a straight line from head to knees, breathing normally.',
    ],
    cues: ['Squeeze glutes', 'Ribs down', 'Look at the floor'],
    avoid: ['Hips sagging', 'Bottom up in the air', 'Holding your breath'],
    easier: 'Hands on a table or wall.',
    harder: 'Up on toes.',
  },
  {
    id: 'clamshell',
    name: 'Clamshell',
    area: 'Hips / glutes',
    mode: 'hold',
    holdSec: 2,
    reps: 12,
    relaxSec: 1,
    sets: 1,
    restSec: 20,
    sides: true,
    sideLabels: ['Lying on left side', 'Lying on right side'],
    steps: [
      'Lie on your side, hips and knees bent, hips stacked.',
      'Keep feet together and lift the top knee.',
      'Hold briefly, lower slowly.',
    ],
    cues: ['Pelvis doesn’t roll back', 'Feel it in the side of the hip'],
    avoid: ['Rolling backward to lift higher'],
    harder: 'Add a mini band above the knees.',
  },
  {
    id: 'hip-hinge',
    name: 'Hip Hinge with Stick',
    area: 'Movement retraining',
    mode: 'timed',
    durationSec: 60,
    repsText: '10 slow reps',
    sets: 1,
    restSec: 30,
    equipment: 'Broomstick or dowel',
    steps: [
      'Stand feet hip-width. Hold a stick along your spine touching three points: back of head, upper back, tailbone.',
      'Soften your knees.',
      'Push your hips back so your torso tilts forward — the stick must keep all three contacts.',
      'Go until you feel the back of your thighs stretch.',
      'Squeeze glutes and drive hips forward to stand.',
    ],
    cues: ['Hips back, not head down', 'Stick never leaves your back', 'This is how you bend to lift'],
    avoid: ['Rounding the back (stick loses contact)', 'Bending only at the waist'],
  },
  {
    id: 'sit-to-stand',
    name: 'Sit-to-Stand (Box Squat)',
    area: 'Legs / lifting pattern',
    mode: 'timed',
    durationSec: 50,
    repsText: '10 controlled reps',
    sets: 2,
    restSec: 40,
    equipment: 'Chair',
    steps: [
      'Stand in front of a chair, feet shoulder-width.',
      'Brace, push your hips back and bend your knees.',
      'Keep your chest up and back neutral; sit down lightly.',
      'Push through your heels to stand fully, squeezing glutes.',
    ],
    cues: ['Knees bend — the legs do the work', 'Chest proud', 'Knees track over toes'],
    avoid: ['Plopping onto the chair', 'Rounding forward to stand'],
    easier: 'Use a higher seat or arms for help.',
    harder: 'Lower seat, or hold a light weight at your chest.',
  },
  {
    id: 'floor-pickup',
    name: 'Safe Floor Pickup Practice',
    area: 'Lifting practice',
    mode: 'timed',
    durationSec: 60,
    repsText: '8 slow reps',
    sets: 1,
    restSec: 40,
    equipment: 'Light bag (1–3 kg)',
    steps: [
      'Place a light bag between your feet. Stand close to it, feet a bit wider than hips.',
      'Brace, push hips back and bend your knees to get down to it — back stays neutral.',
      'Grip it and pull it close to your body.',
      'Stand up by pushing through your legs, keeping the bag close.',
      'Lower it the same way. Turn with your feet, never by twisting your back.',
    ],
    cues: ['Get close', 'Bend knees, hips back', 'Load stays near your belly'],
    avoid: ['Straight-leg bending (how the injury happened)', 'Twisting while holding the load', 'Jerking the load'],
  },
  {
    id: 'suitcase-carry',
    name: 'Suitcase Carry',
    area: 'Side core / grip',
    mode: 'timed',
    durationSec: 30,
    repsText: 'Walk slowly',
    sets: 2,
    restSec: 30,
    sides: true,
    sideLabels: ['Bag in right hand', 'Bag in left hand'],
    equipment: 'Light bag or water bottles (2–5 kg)',
    steps: [
      'Pick up the bag using the safe pickup method.',
      'Stand tall with the bag at your side.',
      'Walk slowly without leaning toward or away from the bag.',
      'Put it down safely and switch hands.',
    ],
    cues: ['Stand tall, shoulders level', 'Resist the lean'],
    avoid: ['Leaning to one side', 'Going too heavy early'],
  },
  {
    id: 'pallof',
    name: 'Pallof Press',
    area: 'Anti-rotation core',
    mode: 'hold',
    holdSec: 3,
    reps: 8,
    relaxSec: 2,
    sets: 1,
    restSec: 30,
    sides: true,
    sideLabels: ['Band on your right', 'Band on your left'],
    equipment: 'Resistance band (skip if none)',
    steps: [
      'Anchor a band at chest height. Stand side-on to it, feet hip-width, knees soft.',
      'Hold the handle at your chest with both hands.',
      'Brace and press straight out in front of you.',
      'Hold — don’t let the band twist you — then bring it back.',
    ],
    cues: ['Hips and shoulders face forward', 'Slow press out and in'],
    avoid: ['Rotating toward the anchor', 'Arching back'],
  },
  {
    id: 'walk',
    name: 'Easy Walk',
    area: 'Cool-down',
    mode: 'timed',
    durationSec: 300,
    repsText: 'Comfortable pace',
    sets: 1,
    restSec: 0,
    steps: [
      'Walk at a comfortable, steady pace — indoors or out.',
      'Stand tall and let your arms swing naturally.',
    ],
    cues: ['Upright posture', 'Relaxed arm swing'],
    avoid: ['Slouching', 'Pushing into pain'],
    harder: 'Build gradually to 20–30 min walks across the day.',
  },
];

const EX_MAP: Record<string, Exercise> = Object.fromEntries(EXERCISES.map((e) => [e.id, e]));

const PROGRAMS: Program[] = [
  {
    id: 'gentle',
    name: 'Gentle Start',
    tag: 'Flare-up days / first week',
    desc: 'Breathing, gentle mobility, bridges and an easy walk. Use when your back is sore.',
    ids: ['breathing', 'pelvic-tilt', 'cat-camel', 'glute-bridge', 'walk'],
  },
  {
    id: 'big3',
    name: 'McGill Big 3',
    tag: 'Daily core endurance',
    desc: 'The classic back-friendly core routine: curl-up, side plank, bird dog.',
    ids: ['cat-camel', 'curl-up', 'side-plank-knees', 'bird-dog'],
  },
  {
    id: 'core',
    name: 'Core Builder',
    tag: 'When Big 3 feels easy',
    desc: 'More volume and variety for the front, sides, back and hips.',
    ids: ['cat-camel', 'dead-bug', 'bird-dog', 'side-plank-knees', 'glute-bridge', 'plank-knees', 'clamshell'],
  },
  {
    id: 'lift',
    name: 'Lift Safe',
    tag: 'Relearn bending & lifting',
    desc: 'Hip hinge, squat and carry practice — so the next suitcase goes up with your legs.',
    ids: ['cat-camel', 'hip-hinge', 'sit-to-stand', 'floor-pickup', 'glute-bridge', 'suitcase-carry', 'pallof'],
  },
  {
    id: 'quick',
    name: 'Quick Daily',
    tag: '~8 minutes',
    desc: 'Short session for busy days.',
    ids: ['breathing', 'cat-camel', 'bird-dog', 'glute-bridge'],
  },
];

const LEVEL_FACTOR: Record<Level, number> = { easy: 0.6, normal: 1, hard: 1.3 };

const DEFAULT_SETTINGS: Settings = { prepSec: 10, voice: true, beep: true, level: 'normal', gender: 'female', rate: 1 };

const LS_SETTINGS = 'workout-settings-v1';
const LS_HISTORY = 'workout-history-v1';
const LS_SELECTION = 'workout-selection-v1';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function scaledEx(ex: Exercise, level: Level): Exercise {
  const f = LEVEL_FACTOR[level];
  if (ex.mode === 'hold') {
    return { ...ex, reps: Math.max(1, Math.round((ex.reps ?? 1) * f)) };
  }
  // keep walks and timed items sensible: round to 5s
  return { ...ex, durationSec: Math.max(10, Math.round(((ex.durationSec ?? 30) * f) / 5) * 5) };
}

function buildPhases(ids: string[], s: Settings): Phase[] {
  const out: Phase[] = [];
  for (const id of ids) {
    const base = EX_MAP[id];
    if (!base) continue;
    const ex = scaledEx(base, s.level);
    out.push({ kind: 'ready', exId: id, set: 1, sets: ex.sets, duration: s.prepSec });
    const sides = ex.sides ? ex.sideLabels ?? ['Left side', 'Right side'] : [undefined];
    for (let set = 1; set <= ex.sets; set++) {
      sides.forEach((side, si) => {
        if (ex.mode === 'hold') {
          const reps = ex.reps ?? 1;
          for (let rep = 1; rep <= reps; rep++) {
            out.push({ kind: 'work', exId: id, set, sets: ex.sets, rep, reps, side, duration: ex.holdSec ?? 5 });
            if (rep < reps) {
              out.push({ kind: 'relax', exId: id, set, sets: ex.sets, rep, reps, side, duration: ex.relaxSec ?? 3 });
            }
          }
        } else {
          out.push({ kind: 'work', exId: id, set, sets: ex.sets, side, duration: ex.durationSec ?? 30 });
        }
        if (ex.sides && si === 0) {
          out.push({ kind: 'switch', exId: id, set, sets: ex.sets, side: sides[1], duration: 6 });
        }
      });
      if (set < ex.sets && ex.restSec > 0) {
        out.push({ kind: 'rest', exId: id, set, sets: ex.sets, duration: ex.restSec });
      }
    }
  }
  return out;
}

function fmt(sec: number) {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

function exSummary(ex: Exercise) {
  const sides = ex.sides ? ' each side' : '';
  if (ex.mode === 'hold') {
    return `${ex.sets} × ${ex.reps} reps · ${ex.holdSec}s hold${sides}`;
  }
  return `${ex.sets} × ${fmt(ex.durationSec ?? 0)}${sides}${ex.repsText ? ` · ${ex.repsText}` : ''}`;
}

function loadLS<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}

function loadLSArray<T>(key: string): T[] {
  try {
    const raw = window.localStorage.getItem(key);
    const v = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function saveLS(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}

const KIND_STYLE: Record<PhaseKind, { label: string; ring: string; bg: string; text: string }> = {
  ready: { label: 'Get ready', ring: '#f59e0b', bg: 'bg-amber-50', text: 'text-amber-700' },
  work: { label: 'Work', ring: '#10b981', bg: 'bg-emerald-50', text: 'text-emerald-700' },
  relax: { label: 'Relax', ring: '#38bdf8', bg: 'bg-sky-50', text: 'text-sky-700' },
  switch: { label: 'Switch sides', ring: '#a78bfa', bg: 'bg-violet-50', text: 'text-violet-700' },
  rest: { label: 'Rest', ring: '#38bdf8', bg: 'bg-sky-50', text: 'text-sky-700' },
};

/* ------------------------------------------------------------------ */
/* Small components                                                    */
/* ------------------------------------------------------------------ */

interface Section {
  title: string;
  lines: string[];
}

function sectionsOf(ex: Exercise): Section[] {
  const out: Section[] = [
    { title: 'Steps', lines: ex.steps },
    { title: 'Cues', lines: ex.cues },
    { title: 'Avoid', lines: ex.avoid },
  ];
  const v = [ex.easier && `Easier: ${ex.easier}`, ex.harder && `Harder: ${ex.harder}`].filter(Boolean) as string[];
  if (v.length) out.push({ title: 'Variations', lines: v });
  return out;
}

function SpeakerIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M11 5 6 9H3v6h3l5 4V5z" fill="currentColor" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
      <path d="M18.5 5.5a9 9 0 0 1 0 13" />
    </svg>
  );
}

function ExerciseDetail({
  ex,
  gender,
  onReadStart,
  stopReading,
  rate = 1,
  onRateChange,
}: {
  ex: Exercise;
  gender?: Gender;
  /** speech rate for read-aloud */
  rate?: number;
  onRateChange?: (r: number) => void;
  /** called when read-aloud starts (used to pause the workout) */
  onReadStart?: () => void;
  /** when this becomes true, any reading stops (e.g. workout resumed) */
  stopReading?: boolean;
}) {
  const sections = useMemo(() => sectionsOf(ex), [ex]);
  const [canSpeak, setCanSpeak] = useState(false);
  const [sec, setSec] = useState<number | null>(null);
  const [line, setLine] = useState(-1);
  const [speaking, setSpeaking] = useState(false);
  const token = useRef(0);
  const speakingRef = useRef(false);
  const lineRef = useRef(-1);
  const rateRef = useRef(rate);
  rateRef.current = rate;

  useEffect(() => {
    setCanSpeak(typeof window !== 'undefined' && 'speechSynthesis' in window);
  }, []);

  const stop = useCallback(() => {
    token.current++;
    if (speakingRef.current) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* ignore */
      }
    }
    speakingRef.current = false;
    setSpeaking(false);
    setLine(-1);
  }, []);

  const close = () => {
    stop();
    setSec(null);
  };

  const readSection = useCallback(
    (start: number, startLine = -1) => {
      if (!sections[start] || !canSpeak) return;
      onReadStart?.();
      token.current++;
      const my = token.current;
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* ignore */
      }
      setSpeaking(true);
      speakingRef.current = true;

      const finish = () => {
        speakingRef.current = false;
        setSpeaking(false);
        setLine(-1);
      };

      // read section si from line `from`, then automatically continue Steps -> Cues -> Avoid -> Variations
      const run = (si: number, from: number) => {
        const section = sections[si];
        if (!section) return finish();
        setSec(si);
        const say = (li: number) => {
          if (token.current !== my) return;
          if (li >= section.lines.length) {
            setTimeout(() => {
              if (token.current === my) run(si + 1, -1);
            }, 400);
            return;
          }
          setLine(li);
          lineRef.current = li;
          const text = li === -1 ? `${section.title}.` : `${section.title === 'Steps' ? `Step ${li + 1}. ` : ''}${section.lines[li]}`;
          const u = new SpeechSynthesisUtterance(text);
          u.rate = rateRef.current;
          u.onend = () => say(li + 1);
          u.onerror = () => {
            if (token.current === my) finish();
          };
          window.speechSynthesis.speak(u);
        };
        say(from);
      };
      // small delay so cancel() settles before the new speech (Chrome quirk)
      setTimeout(() => run(start, startLine), 80);
    },
    [sections, canSpeak, onReadStart],
  );

  // new exercise: stop any reading and reset
  useEffect(() => {
    stop();
    setSec(null);
  }, [ex.id, stop]);

  // speed changed while reading: restart the current line at the new speed
  const firstRate = useRef(true);
  useEffect(() => {
    if (firstRate.current) {
      firstRate.current = false;
      return;
    }
    if (speakingRef.current && sec !== null) readSection(sec, Math.max(0, lineRef.current));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rate]);

  // workout resumed
  useEffect(() => {
    if (stopReading && speakingRef.current) stop();
  }, [stopReading, stop]);

  // unmount
  useEffect(
    () => () => {
      token.current++;
      if (speakingRef.current) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          /* ignore */
        }
      }
    },
    [],
  );

  const hl = (si: number, i: number) => (sec === si && line === i ? 'rounded bg-yellow-200 px-1 -mx-1 transition-colors' : '');
  const headSpeaker = (si: number, color: string) =>
    canSpeak && (
      <button
        onClick={() => readSection(si)}
        className={`rounded p-1 ${color} hover:bg-black/5 ${sec === si && speaking ? 'animate-pulse' : ''}`}
        aria-label={`Read ${sections[si].title} aloud`}
        title={`Read ${sections[si].title} aloud`}
      >
        <SpeakerIcon />
      </button>
    );

  return (
    <div className="space-y-3 text-sm">
      {gender && hasFigure(ex.id) && (
        <div className="mx-auto max-w-sm rounded-xl bg-neutral-50 p-2">
          <WorkoutFigure exId={ex.id} gender={gender} mode="loop" className="h-44 w-full" />
        </div>
      )}

      {canSpeak && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-neutral-200 bg-neutral-50 p-2">
          {sec === null ? (
            <button
              onClick={() => readSection(0)}
              className="flex items-center gap-2 rounded-lg bg-emerald-600 px-3 py-1.5 font-medium text-white hover:bg-emerald-700"
            >
              <SpeakerIcon /> Read aloud
            </button>
          ) : (
            <>
              <button
                onClick={() => readSection(sec - 1)}
                disabled={sec === 0}
                className="rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 hover:bg-neutral-100 disabled:opacity-30"
                aria-label="Previous section"
              >
                ⏮
              </button>
              <button
                onClick={() => (speaking ? stop() : readSection(sec))}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 font-medium text-white hover:bg-emerald-700"
              >
                {speaking ? (
                  '⏹ Stop'
                ) : (
                  <>
                    <SpeakerIcon /> Replay
                  </>
                )}
              </button>
              <button
                onClick={() => readSection(sec + 1)}
                disabled={sec >= sections.length - 1}
                className="rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 hover:bg-neutral-100 disabled:opacity-30"
                aria-label="Next section"
              >
                {sections[sec + 1] ? `${sections[sec + 1].title} ⏭` : '⏭'}
              </button>
              <div className="flex flex-wrap gap-1">
                {sections.map((s, i) => (
                  <button
                    key={s.title}
                    onClick={() => readSection(i)}
                    className={`rounded-full px-2.5 py-1 text-xs ${
                      i === sec ? 'bg-emerald-100 font-semibold text-emerald-800' : 'bg-white text-neutral-600 hover:bg-neutral-100'
                    }`}
                  >
                    {s.title}
                  </button>
                ))}
              </div>
              <button onClick={close} className="ml-auto rounded px-2 py-1 text-neutral-500 hover:bg-neutral-200" aria-label="Close reader">
                ✕
              </button>
            </>
          )}
          {onReadStart && sec === null && <span className="text-xs text-neutral-500">Pauses the workout · reads Steps → Cues → Avoid</span>}
          {onRateChange && (
            <label className={`flex items-center gap-1.5 text-xs text-neutral-600 ${sec === null ? 'ml-auto' : 'w-full sm:w-auto'}`}>
              <span>Speed</span>
              <input
                type="range"
                min={0.5}
                max={2}
                step={0.1}
                value={rate}
                onChange={(e) => onRateChange(Number(e.target.value))}
                className="w-24 accent-emerald-600"
                aria-label="Reading speed"
              />
              <span className="w-9 tabular-nums font-semibold text-neutral-800">{rate.toFixed(1)}×</span>
              {[0.8, 1, 1.3].map((r) => (
                <button
                  key={r}
                  onClick={() => onRateChange(r)}
                  className={`rounded px-1.5 py-0.5 ${Math.abs(rate - r) < 0.05 ? 'bg-emerald-100 font-semibold text-emerald-800' : 'bg-white hover:bg-neutral-100'}`}
                >
                  {r === 0.8 ? 'Slow' : r === 1 ? 'Normal' : 'Fast'}
                </button>
              ))}
            </label>
          )}
        </div>
      )}

      {ex.equipment && (
        <p className="text-neutral-600">
          <span className="font-medium">Equipment:</span> {ex.equipment}
        </p>
      )}
      <div>
        <div className="mb-1 flex items-center gap-1">
          <h4 className="font-semibold text-neutral-800">Steps</h4>
          {headSpeaker(0, 'text-neutral-600')}
        </div>
        <ol className="list-decimal space-y-1 pl-5 text-neutral-700">
          {ex.steps.map((s, i) => (
            <li key={i}>
              <span className={hl(0, i)}>{s}</span>
            </li>
          ))}
        </ol>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg bg-emerald-50 p-3">
          <div className="mb-1 flex items-center gap-1">
            <h4 className="font-semibold text-emerald-800">Cues</h4>
            {headSpeaker(1, 'text-emerald-700')}
          </div>
          <ul className="list-disc space-y-0.5 pl-5 text-emerald-900">
            {ex.cues.map((c, i) => (
              <li key={i}>
                <span className={hl(1, i)}>{c}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-lg bg-rose-50 p-3">
          <div className="mb-1 flex items-center gap-1">
            <h4 className="font-semibold text-rose-800">Avoid</h4>
            {headSpeaker(2, 'text-rose-700')}
          </div>
          <ul className="list-disc space-y-0.5 pl-5 text-rose-900">
            {ex.avoid.map((c, i) => (
              <li key={i}>
                <span className={hl(2, i)}>{c}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      {sections[3] && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {sections[3].lines.map((l, i) => (
            <span key={i} className={`rounded bg-neutral-100 px-2 py-1 ${sec === 3 && line === i ? 'bg-yellow-200' : ''}`}>
              {l}
            </span>
          ))}
          {headSpeaker(3, 'text-neutral-600')}
        </div>
      )}
    </div>
  );
}

function PainSlider({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  const color = value <= 2 ? 'text-emerald-600' : value <= 5 ? 'text-amber-600' : 'text-rose-600';
  return (
    <label className="block">
      <div className="mb-1 flex items-center justify-between text-sm">
        <span className="font-medium text-neutral-700">{label}</span>
        <span className={`font-bold ${color}`}>{value}/10</span>
      </div>
      <input
        type="range"
        min={0}
        max={10}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-emerald-600"
      />
    </label>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm text-neutral-700">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-emerald-600" />
      {label}
    </label>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function WorkoutPage() {
  const [view, setView] = useState<'select' | 'play' | 'done'>('select');
  const [programId, setProgramId] = useState<string>('big3');
  const [selectedIds, setSelectedIds] = useState<string[]>(PROGRAMS[1].ids);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [history, setHistory] = useState<LogEntry[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showSafety, setShowSafety] = useState(true);
  const [showLibrary, setShowLibrary] = useState(false);
  const [painBefore, setPainBefore] = useState(2);
  const [painAfter, setPainAfter] = useState(2);
  const [notes, setNotes] = useState('');
  const [saved, setSaved] = useState(false);

  // player
  const [phases, setPhases] = useState<Phase[]>([]);
  const [phaseIdx, setPhaseIdx] = useState(0);
  const [remaining, setRemaining] = useState(0);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [showSteps, setShowSteps] = useState(true);

  const audioRef = useRef<AudioContext | null>(null);
  const wakeRef = useRef<{ release: () => Promise<void> } | null>(null);
  const lastBeepRef = useRef<number>(-1);

  /* ---------- persistence ---------- */
  useEffect(() => {
    setSettings(loadLS(LS_SETTINGS, DEFAULT_SETTINGS));
    setHistory(loadLSArray<LogEntry>(LS_HISTORY));
    const sel = loadLS<{ programId: string; ids: string[] }>(LS_SELECTION, { programId: 'big3', ids: PROGRAMS[1].ids });
    if (sel.ids?.length) {
      setProgramId(sel.programId);
      setSelectedIds(sel.ids.filter((id) => EX_MAP[id]));
    }
  }, []);

  useEffect(() => saveLS(LS_SETTINGS, settings), [settings]);
  useEffect(() => saveLS(LS_SELECTION, { programId, ids: selectedIds }), [programId, selectedIds]);

  /* ---------- derived ---------- */
  const program = PROGRAMS.find((p) => p.id === programId);
  const programName = program && program.ids.join() === selectedIds.join() ? program.name : 'Custom';

  const previewPhases = useMemo(() => buildPhases(selectedIds, settings), [selectedIds, settings]);
  const previewTotal = useMemo(() => previewPhases.reduce((a, p) => a + p.duration, 0), [previewPhases]);

  const totalSec = useMemo(() => phases.reduce((a, p) => a + p.duration, 0), [phases]);
  const elapsedSec = useMemo(() => {
    let t = 0;
    for (let i = 0; i < phaseIdx && i < phases.length; i++) t += phases[i].duration;
    const cur = phases[phaseIdx];
    if (cur) t += Math.max(0, cur.duration - remaining);
    return t;
  }, [phases, phaseIdx, remaining]);

  const last7 = useMemo(() => {
    const cutoff = Date.now() - 7 * 24 * 3600 * 1000;
    return history.filter((h) => new Date(h.date).getTime() >= cutoff).length;
  }, [history]);

  /* ---------- audio / voice ---------- */
  const beep = useCallback(
    (freq = 880, dur = 0.12) => {
      if (!settings.beep) return;
      const ctx = audioRef.current;
      if (!ctx) return;
      try {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.frequency.value = freq;
        o.type = 'sine';
        g.gain.setValueAtTime(0.25, ctx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
        o.connect(g).connect(ctx.destination);
        o.start();
        o.stop(ctx.currentTime + dur);
      } catch {
        /* ignore */
      }
    },
    [settings.beep],
  );

  const speak = useCallback(
    (text: string) => {
      if (!settings.voice || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.rate = settings.rate;
        window.speechSynthesis.speak(u);
      } catch {
        /* ignore */
      }
    },
    [settings.voice, settings.rate],
  );

  const announce = useCallback(
    (p: Phase) => {
      const ex = scaledEx(EX_MAP[p.exId], settings.level);
      switch (p.kind) {
        case 'ready':
          beep(520, 0.15);
          speak(`Next: ${ex.name}. ${exSummary(ex)}`);
          break;
        case 'work':
          beep(1040, 0.18);
          if (ex.mode === 'timed') speak(`${p.side ? p.side + '. ' : ''}Go. ${ex.repsText ?? ''}`);
          else if (p.rep === 1) speak(`${p.side ? p.side + '. ' : ''}Set ${p.set}. Hold`);
          else speak(`Rep ${p.rep}. Hold`);
          break;
        case 'relax':
          beep(600, 0.1);
          speak('Relax');
          break;
        case 'switch':
          beep(700, 0.15);
          speak(`Switch. ${p.side ?? ''}`);
          break;
        case 'rest':
          beep(600, 0.15);
          speak(`Rest ${p.duration} seconds`);
          break;
      }
    },
    [beep, speak, settings.level],
  );

  /* ---------- wake lock ---------- */
  const requestWake = async () => {
    try {
      const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } };
      if (nav.wakeLock) wakeRef.current = await nav.wakeLock.request('screen');
    } catch {
      /* ignore */
    }
  };
  const releaseWake = () => {
    wakeRef.current?.release().catch(() => {});
    wakeRef.current = null;
  };

  /* ---------- player control ---------- */
  const finish = useCallback(
    (completed: boolean, stoppedForPain = false) => {
      setRunning(false);
      releaseWake();
      setResult({ completed, stoppedForPain, elapsedSec, program: programName });
      setPainAfter(painBefore);
      setSaved(false);
      setNotes('');
      setView('done');
      if (completed) speak('Workout complete. Well done.');
      else if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
    },
    [elapsedSec, programName, painBefore, speak],
  );

  const goTo = useCallback(
    (i: number) => {
      if (i >= phases.length) {
        finish(true);
        return;
      }
      const idx = Math.max(0, i);
      setPhaseIdx(idx);
      setRemaining(phases[idx].duration);
      lastBeepRef.current = -1;
      announce(phases[idx]);
    },
    [phases, finish, announce],
  );

  const start = () => {
    if (!selectedIds.length) return;
    try {
      if (!audioRef.current) {
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        audioRef.current = new AC();
      }
      audioRef.current.resume();
    } catch {
      /* ignore */
    }
    const ph = buildPhases(selectedIds, settings);
    setPhases(ph);
    setPhaseIdx(0);
    setRemaining(ph[0]?.duration ?? 0);
    lastBeepRef.current = -1;
    setView('play');
    setRunning(true);
    requestWake();
    if (ph[0]) setTimeout(() => announce(ph[0]), 50);
  };

  // tick
  useEffect(() => {
    if (!running || view !== 'play') return;
    let last = performance.now();
    const id = setInterval(() => {
      const now = performance.now();
      const dt = (now - last) / 1000;
      last = now;
      setRemaining((r) => r - dt);
    }, 200);
    return () => clearInterval(id);
  }, [running, view]);

  // advance + countdown beeps
  useEffect(() => {
    if (view !== 'play' || !running) return;
    const cur = phases[phaseIdx];
    if (!cur) return;
    if (remaining <= 0) {
      goTo(phaseIdx + 1);
      return;
    }
    const sec = Math.ceil(remaining);
    if (cur.duration >= 6 && sec <= 3 && sec !== lastBeepRef.current) {
      lastBeepRef.current = sec;
      beep(880, 0.08);
    }
  }, [remaining, running, view, phases, phaseIdx, goTo, beep]);

  // re-acquire wake lock when tab becomes visible
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'visible' && view === 'play') requestWake();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [view]);

  const exStartIdx = useCallback(
    (from: number, dir: -1 | 1) => {
      const curEx = phases[from]?.exId;
      if (dir === 1) {
        for (let i = from + 1; i < phases.length; i++) if (phases[i].kind === 'ready' && phases[i].exId !== curEx) return i;
        return phases.length;
      }
      // back: start of current exercise, or previous exercise if already near its start
      let startCur = from;
      while (startCur > 0 && !(phases[startCur].kind === 'ready')) startCur--;
      if (from - startCur > 1) return startCur;
      let i = startCur - 1;
      while (i > 0 && phases[i].kind !== 'ready') i--;
      return Math.max(0, i);
    },
    [phases],
  );

  const togglePause = useCallback(() => {
    setRunning((r) => {
      if (r && typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
      return !r;
    });
  }, []);

  const pauseForReading = useCallback(() => setRunning(false), []);
  const setRate = useCallback((r: number) => setSettings((s) => ({ ...s, rate: Math.round(r * 10) / 10 })), []);

  // keyboard
  useEffect(() => {
    if (view !== 'play') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        togglePause();
      } else if (e.key === 'ArrowRight') goTo(phaseIdx + 1);
      else if (e.key === 'ArrowLeft') goTo(exStartIdx(phaseIdx, -1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, togglePause, goTo, phaseIdx, exStartIdx]);

  useEffect(() => () => releaseWake(), []);

  /* ---------- selection helpers ---------- */
  const pickProgram = (p: Program) => {
    setProgramId(p.id);
    setSelectedIds(p.ids);
    setExpanded(null);
  };
  const toggleEx = (id: string) =>
    setSelectedIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  const move = (i: number, d: -1 | 1) =>
    setSelectedIds((ids) => {
      const j = i + d;
      if (j < 0 || j >= ids.length) return ids;
      const n = [...ids];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });

  const saveLog = () => {
    if (!result) return;
    const entry: LogEntry = {
      date: new Date().toISOString(),
      program: result.program,
      minutes: Math.round((result.elapsedSec / 60) * 10) / 10,
      completed: result.completed,
      painBefore,
      painAfter,
      notes: notes.trim(),
    };
    const next = [entry, ...history].slice(0, 100);
    setHistory(next);
    saveLS(LS_HISTORY, next);
    setSaved(true);
  };

  const clearLog = () => {
    if (!window.confirm('Clear all workout history?')) return;
    setHistory([]);
    saveLS(LS_HISTORY, []);
  };

  /* ================================================================ */
  /* PLAY VIEW                                                         */
  /* ================================================================ */
  if (view === 'play') {
    const cur = phases[phaseIdx];
    if (!cur) return null;
    const ex = scaledEx(EX_MAP[cur.exId], settings.level);
    const style = KIND_STYLE[cur.kind];
    const frac = cur.duration > 0 ? Math.min(1, Math.max(0, 1 - remaining / cur.duration)) : 1;
    const R = 88;
    const C = 2 * Math.PI * R;
    const next = phases[phaseIdx + 1];
    const nextEx = next ? EX_MAP[next.exId] : null;
    const exNumber = selectedIds.indexOf(cur.exId) + 1;

    let nextLabel = 'Finish';
    if (next) {
      if (next.kind === 'ready') nextLabel = `Next exercise: ${nextEx?.name}`;
      else if (next.kind === 'work') nextLabel = next.rep ? `Rep ${next.rep}/${next.reps}` : 'Work';
      else nextLabel = KIND_STYLE[next.kind].label;
    }

    return (
      <main className="mx-auto max-w-3xl px-4 py-6">
        <div className="mb-4 flex items-center justify-between text-sm text-neutral-600">
          <span>
            {programName} · Exercise {exNumber}/{selectedIds.length}
          </span>
          <span>
            {fmt(elapsedSec)} / {fmt(totalSec)}
          </span>
        </div>
        <div className="mb-6 h-2 w-full overflow-hidden rounded-full bg-neutral-200">
          <div className="h-full bg-emerald-500 transition-all" style={{ width: `${(elapsedSec / Math.max(1, totalSec)) * 100}%` }} />
        </div>

        <div className={`rounded-2xl ${style.bg} p-6 text-center`}>
          <div className={`text-sm font-semibold uppercase tracking-wide ${style.text}`}>{style.label}</div>
          <h1 className="mt-1 text-2xl font-bold text-neutral-900 sm:text-3xl">{ex.name}</h1>
          <p className="mt-1 text-sm text-neutral-600">{ex.area}</p>

          <div className="my-6 flex flex-col items-center justify-center gap-4 sm:flex-row sm:gap-8">
          {hasFigure(ex.id) && (
            <div className="w-full max-w-xs rounded-xl bg-white/80 p-2 shadow-sm">
              <WorkoutFigure
                exId={ex.id}
                gender={settings.gender}
                mode="live"
                active={cur.kind === 'work'}
                running={running}
                flip={!!cur.side && ex.sideLabels?.indexOf(cur.side) === 1}
                className="h-48 w-full"
              />
            </div>
          )}
          <div className="relative h-52 w-52 shrink-0">
            <svg viewBox="0 0 200 200" className="h-full w-full -rotate-90">
              <circle cx="100" cy="100" r={R} fill="none" stroke="#e5e7eb" strokeWidth="12" />
              <circle
                cx="100"
                cy="100"
                r={R}
                fill="none"
                stroke={style.ring}
                strokeWidth="12"
                strokeLinecap="round"
                strokeDasharray={C}
                strokeDashoffset={C * (1 - frac)}
                style={{ transition: 'stroke-dashoffset 0.2s linear' }}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <div className="text-5xl font-bold tabular-nums text-neutral-900">{fmt(remaining)}</div>
              {!running && <div className="mt-1 text-xs font-semibold text-neutral-500">PAUSED</div>}
            </div>
          </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
            <span className="rounded-full bg-white px-3 py-1 shadow-sm">
              Set {cur.set}/{cur.sets}
            </span>
            {cur.rep && (
              <span className="rounded-full bg-white px-3 py-1 shadow-sm">
                Rep {cur.rep}/{cur.reps}
              </span>
            )}
            {cur.side && <span className="rounded-full bg-white px-3 py-1 shadow-sm">{cur.side}</span>}
            {ex.mode === 'timed' && ex.repsText && cur.kind === 'work' && (
              <span className="rounded-full bg-white px-3 py-1 shadow-sm">{ex.repsText}</span>
            )}
          </div>

          <p className="mt-4 text-sm text-neutral-500">Up next: {nextLabel}</p>
        </div>

        <div className="mt-5 grid grid-cols-3 gap-3">
          <button
            onClick={() => goTo(exStartIdx(phaseIdx, -1))}
            className="rounded-xl border border-neutral-300 bg-white py-3 font-medium text-neutral-700 hover:bg-neutral-50"
          >
            ⏮ Prev
          </button>
          <button
            onClick={togglePause}
            className="rounded-xl bg-emerald-600 py-3 font-semibold text-white hover:bg-emerald-700"
          >
            {running ? '⏸ Pause' : '▶ Resume'}
          </button>
          <button
            onClick={() => goTo(phaseIdx + 1)}
            className="rounded-xl border border-neutral-300 bg-white py-3 font-medium text-neutral-700 hover:bg-neutral-50"
          >
            Skip ⏭
          </button>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <button
            onClick={() => goTo(exStartIdx(phaseIdx, 1))}
            className="rounded-xl border border-neutral-300 bg-white py-2 text-sm text-neutral-700 hover:bg-neutral-50"
          >
            Next exercise ⏩
          </button>
          <button
            onClick={() => finish(false)}
            className="rounded-xl border border-neutral-300 bg-white py-2 text-sm text-neutral-700 hover:bg-neutral-50"
          >
            End workout
          </button>
        </div>
        <button
          onClick={() => finish(false, true)}
          className="mt-3 w-full rounded-xl border-2 border-rose-300 bg-rose-50 py-3 font-semibold text-rose-700 hover:bg-rose-100"
        >
          ⚠ Sharp pain / pain down the leg — stop now
        </button>

        <section className="mt-6 rounded-2xl border border-neutral-200 bg-white p-5">
          <button onClick={() => setShowSteps((s) => !s)} className="flex w-full items-center justify-between text-left">
            <h2 className="font-semibold text-neutral-900">How to do it</h2>
            <span className="text-sm text-neutral-500">{showSteps ? 'Hide' : 'Show'}</span>
          </button>
          {showSteps && (
            <div className="mt-3">
              <ExerciseDetail
                ex={ex}
                onReadStart={pauseForReading}
                stopReading={running}
                rate={settings.rate}
                onRateChange={setRate}
              />
            </div>
          )}
        </section>

        <p className="mt-4 text-center text-xs text-neutral-400">Space = pause · → = skip · ← = previous</p>
      </main>
    );
  }

  /* ================================================================ */
  /* DONE VIEW                                                         */
  /* ================================================================ */
  if (view === 'done' && result) {
    const worse = painAfter - painBefore >= 2;
    return (
      <main className="mx-auto max-w-2xl px-4 py-8">
        <div className={`rounded-2xl p-6 ${result.stoppedForPain ? 'bg-rose-50' : 'bg-emerald-50'}`}>
          <h1 className="text-2xl font-bold text-neutral-900">
            {result.stoppedForPain ? 'Stopped for pain' : result.completed ? 'Workout complete 🎉' : 'Workout ended'}
          </h1>
          <p className="mt-1 text-neutral-700">
            {result.program} · {fmt(result.elapsedSec)} done
          </p>
        </div>

        {result.stoppedForPain && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-white p-4 text-sm text-neutral-700">
            <p className="font-semibold text-rose-700">Good call stopping.</p>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>Lie on your back with knees bent or supported, and breathe slowly for a few minutes.</li>
              <li>Next session, use the Gentle Start program or the Easy level, and skip the exercise that hurt.</li>
              <li>If pain keeps coming back, or you get pain, numbness or tingling down the leg, see a physiotherapist or doctor.</li>
            </ul>
          </div>
        )}

        <div className="mt-6 space-y-4 rounded-2xl border border-neutral-200 bg-white p-5">
          <PainSlider label="Back pain now" value={painAfter} onChange={setPainAfter} />
          <p className="text-xs text-neutral-500">Before you started: {painBefore}/10</p>
          {worse && (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
              Pain went up by 2 or more. Drop to an easier program or level next time. If it’s still worse tomorrow morning, rest a
              day and check with a physio.
            </p>
          )}
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-neutral-700">Notes (optional)</span>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              placeholder="e.g. side plank felt easy, bird dog wobbly on left"
              className="w-full rounded-lg border border-neutral-300 p-2 focus:border-emerald-500 focus:outline-none"
            />
          </label>
          <div className="flex flex-wrap gap-3">
            <button
              onClick={saveLog}
              disabled={saved}
              className="rounded-xl bg-emerald-600 px-5 py-2.5 font-semibold text-white hover:bg-emerald-700 disabled:bg-emerald-300"
            >
              {saved ? 'Saved ✓' : 'Save to log'}
            </button>
            <button
              onClick={() => setView('select')}
              className="rounded-xl border border-neutral-300 px-5 py-2.5 font-medium text-neutral-700 hover:bg-neutral-50"
            >
              Back to workouts
            </button>
          </div>
        </div>
      </main>
    );
  }

  /* ================================================================ */
  /* SELECT VIEW                                                       */
  /* ================================================================ */
  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <header className="mb-6">
        <h1 className="text-3xl font-bold text-neutral-900">Back-Safe Core Workout</h1>
        <p className="mt-1 text-neutral-600">
          Build core endurance and relearn safe lifting after a lower back strain. Pick a program, adjust, press start.
        </p>
        {history.length > 0 && (
          <p className="mt-2 text-sm text-emerald-700">
            {last7} session{last7 === 1 ? '' : 's'} in the last 7 days · {history.length} total
          </p>
        )}
      </header>

      {/* Safety */}
      <section className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 p-4">
        <button onClick={() => setShowSafety((s) => !s)} className="flex w-full items-center justify-between text-left">
          <h2 className="font-semibold text-amber-900">⚠ Safety rules — read first</h2>
          <span className="text-sm text-amber-700">{showSafety ? 'Hide' : 'Show'}</span>
        </button>
        {showSafety && (
          <div className="mt-3 grid gap-4 text-sm text-amber-900 sm:grid-cols-2">
            <ul className="list-disc space-y-1 pl-5">
              <li>Mild discomfort (up to about 3/10) that settles within a day is usually OK.</li>
              <li>Stop an exercise if pain is sharp, builds up, or travels down your leg.</li>
              <li>Move slowly. Quality over reps. Breathe throughout.</li>
              <li>Skip sit-ups, toe-touches and heavy lifting for now.</li>
              <li>Morning: your discs are stiffer — wait 1 hour after waking for core work.</li>
            </ul>
            <div className="rounded-lg bg-white/70 p-3">
              <p className="font-semibold text-rose-700">See a doctor urgently if you have:</p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-rose-800">
                <li>Numbness around the groin or inner thighs</li>
                <li>New bladder or bowel problems</li>
                <li>Leg weakness or foot drop</li>
                <li>Fever, or night pain that doesn’t ease</li>
              </ul>
              <p className="mt-2 text-xs text-neutral-600">
                This page is a general guide, not a diagnosis. A physio can tailor exercises to your injury.
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Programs */}
      <section className="mb-8">
        <h2 className="mb-3 text-lg font-semibold text-neutral-900">1. Choose a program</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {PROGRAMS.map((p) => {
            const active = programId === p.id && programName !== 'Custom';
            const mins = Math.round(buildPhases(p.ids, settings).reduce((a, x) => a + x.duration, 0) / 60);
            return (
              <button
                key={p.id}
                onClick={() => pickProgram(p)}
                className={`rounded-2xl border-2 p-4 text-left transition ${
                  active ? 'border-emerald-500 bg-emerald-50' : 'border-neutral-200 bg-white hover:border-neutral-300'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-semibold text-neutral-900">{p.name}</h3>
                  <span className="shrink-0 rounded-full bg-neutral-100 px-2 py-0.5 text-xs text-neutral-600">~{mins} min</span>
                </div>
                <p className="text-xs font-medium text-emerald-700">{p.tag}</p>
                <p className="mt-2 text-sm text-neutral-600">{p.desc}</p>
                <p className="mt-2 text-xs text-neutral-500">{p.ids.length} exercises</p>
              </button>
            );
          })}
        </div>
        <p className="mt-3 text-xs text-neutral-500">
          Suggested path: Gentle Start (week 1) → McGill Big 3 daily (weeks 2–4) → Core Builder + Lift Safe on alternate days.
        </p>
      </section>

      {/* Settings + pain */}
      <section className="mb-8 grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-neutral-200 bg-white p-5">
          <h2 className="mb-3 text-lg font-semibold text-neutral-900">2. Settings</h2>
          <div className="space-y-4">
            <div>
              <span className="mb-1 block text-sm font-medium text-neutral-700">Level</span>
              <div className="flex gap-2">
                {(['easy', 'normal', 'hard'] as Level[]).map((l) => (
                  <button
                    key={l}
                    onClick={() => setSettings((s) => ({ ...s, level: l }))}
                    className={`flex-1 rounded-lg border px-3 py-2 text-sm capitalize ${
                      settings.level === l ? 'border-emerald-500 bg-emerald-50 font-semibold text-emerald-800' : 'border-neutral-300'
                    }`}
                  >
                    {l}
                  </button>
                ))}
              </div>
              <p className="mt-1 text-xs text-neutral-500">Scales reps and timed durations (60% / 100% / 130%).</p>
            </div>
            <div>
              <span className="mb-1 block text-sm font-medium text-neutral-700">Get-ready time before each exercise</span>
              <div className="flex gap-2">
                {[5, 10, 15, 20].map((n) => (
                  <button
                    key={n}
                    onClick={() => setSettings((s) => ({ ...s, prepSec: n }))}
                    className={`flex-1 rounded-lg border px-3 py-2 text-sm ${
                      settings.prepSec === n ? 'border-emerald-500 bg-emerald-50 font-semibold text-emerald-800' : 'border-neutral-300'
                    }`}
                  >
                    {n}s
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className="mb-1 block text-sm font-medium text-neutral-700">Demo figure</span>
              <div className="flex gap-2">
                {(['female', 'male'] as Gender[]).map((g) => (
                  <button
                    key={g}
                    onClick={() => setSettings((s) => ({ ...s, gender: g }))}
                    className={`flex-1 rounded-lg border px-3 py-2 text-sm capitalize ${
                      settings.gender === g ? 'border-emerald-500 bg-emerald-50 font-semibold text-emerald-800' : 'border-neutral-300'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>
            <label className="block">
              <span className="mb-1 flex items-center justify-between text-sm font-medium text-neutral-700">
                <span>Voice speed (cues + read aloud)</span>
                <span className="tabular-nums text-emerald-700">{settings.rate.toFixed(1)}×</span>
              </span>
              <input
                type="range"
                min={0.5}
                max={2}
                step={0.1}
                value={settings.rate}
                onChange={(e) => setRate(Number(e.target.value))}
                className="w-full accent-emerald-600"
              />
            </label>
            <div className="flex flex-wrap gap-5">
              <Toggle label="Voice cues" checked={settings.voice} onChange={(v) => setSettings((s) => ({ ...s, voice: v }))} />
              <Toggle label="Beeps" checked={settings.beep} onChange={(v) => setSettings((s) => ({ ...s, beep: v }))} />
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-neutral-200 bg-white p-5">
          <h2 className="mb-3 text-lg font-semibold text-neutral-900">3. How’s your back today?</h2>
          <PainSlider label="Pain right now" value={painBefore} onChange={setPainBefore} />
          {painBefore >= 6 ? (
            <p className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
              That’s high. Consider resting, an easy walk, or Gentle Start at Easy level only.
            </p>
          ) : painBefore >= 4 ? (
            <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Moderate pain — Gentle Start or Easy level is a good choice today.</p>
          ) : (
            <p className="mt-3 text-sm text-neutral-500">Good to go. Stop any exercise that makes pain sharp or spread.</p>
          )}
        </div>
      </section>

      {/* Selected exercises */}
      <section className="mb-8">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <h2 className="text-lg font-semibold text-neutral-900">
            4. Exercises <span className="text-sm font-normal text-neutral-500">({programName})</span>
          </h2>
          <button onClick={() => setShowLibrary((s) => !s)} className="text-sm font-medium text-emerald-700 hover:underline">
            {showLibrary ? 'Close library' : '+ Add / remove exercises'}
          </button>
        </div>

        {showLibrary && (
          <div className="mb-4 grid gap-2 rounded-2xl border border-neutral-200 bg-neutral-50 p-4 sm:grid-cols-2">
            {EXERCISES.map((e) => (
              <label key={e.id} className="flex cursor-pointer items-start gap-2 rounded-lg bg-white p-2 text-sm">
                <input
                  type="checkbox"
                  checked={selectedIds.includes(e.id)}
                  onChange={() => toggleEx(e.id)}
                  className="mt-0.5 h-4 w-4 accent-emerald-600"
                />
                <span>
                  <span className="font-medium text-neutral-800">{e.name}</span>
                  <span className="block text-xs text-neutral-500">
                    {e.area}
                    {e.equipment ? ` · ${e.equipment}` : ''}
                  </span>
                </span>
              </label>
            ))}
          </div>
        )}

        {selectedIds.length === 0 ? (
          <p className="rounded-xl border border-dashed border-neutral-300 p-6 text-center text-neutral-500">
            No exercises selected. Pick a program or add from the library.
          </p>
        ) : (
          <ol className="space-y-2">
            {selectedIds.map((id, i) => {
              const ex = scaledEx(EX_MAP[id], settings.level);
              const open = expanded === id;
              return (
                <li key={id} className="rounded-2xl border border-neutral-200 bg-white">
                  <div className="flex items-center gap-3 p-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-sm font-bold text-emerald-800">
                      {i + 1}
                    </span>
                    <button onClick={() => setExpanded(open ? null : id)} className="min-w-0 flex-1 text-left">
                      <div className="font-medium text-neutral-900">{ex.name}</div>
                      <div className="truncate text-xs text-neutral-500">
                        {ex.area} · {exSummary(ex)}
                      </div>
                    </button>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        onClick={() => move(i, -1)}
                        disabled={i === 0}
                        className="rounded px-2 py-1 text-neutral-500 hover:bg-neutral-100 disabled:opacity-30"
                        aria-label="Move up"
                      >
                        ↑
                      </button>
                      <button
                        onClick={() => move(i, 1)}
                        disabled={i === selectedIds.length - 1}
                        className="rounded px-2 py-1 text-neutral-500 hover:bg-neutral-100 disabled:opacity-30"
                        aria-label="Move down"
                      >
                        ↓
                      </button>
                      <button
                        onClick={() => toggleEx(id)}
                        className="rounded px-2 py-1 text-rose-500 hover:bg-rose-50"
                        aria-label="Remove"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                  {open && (
                    <div className="border-t border-neutral-100 p-4">
                      <ExerciseDetail ex={ex} gender={settings.gender} rate={settings.rate} onRateChange={setRate} />
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {/* Start */}
      <div className="sticky bottom-4 z-10 mb-10 flex items-center justify-between gap-4 rounded-2xl border border-neutral-200 bg-white/95 p-4 shadow-lg backdrop-blur">
        <div className="text-sm text-neutral-600">
          <span className="font-semibold text-neutral-900">{selectedIds.length}</span> exercises ·{' '}
          <span className="font-semibold text-neutral-900">~{Math.round(previewTotal / 60)} min</span>
        </div>
        <button
          onClick={start}
          disabled={!selectedIds.length}
          className="rounded-xl bg-emerald-600 px-8 py-3 font-semibold text-white shadow hover:bg-emerald-700 disabled:bg-neutral-300"
        >
          ▶ Start workout
        </button>
      </div>

      {/* History */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-neutral-900">Log</h2>
          {history.length > 0 && (
            <button onClick={clearLog} className="text-xs text-neutral-500 hover:text-rose-600">
              Clear log
            </button>
          )}
        </div>
        {history.length === 0 ? (
          <p className="text-sm text-neutral-500">No sessions yet. Your saved workouts will show here (stored in this browser).</p>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-neutral-200 bg-white">
            <table className="w-full text-sm">
              <thead className="bg-neutral-50 text-left text-xs uppercase text-neutral-500">
                <tr>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Program</th>
                  <th className="px-3 py-2">Min</th>
                  <th className="px-3 py-2">Pain</th>
                  <th className="px-3 py-2">Notes</th>
                </tr>
              </thead>
              <tbody>
                {history.slice(0, 20).map((h, i) => (
                  <tr key={i} className="border-t border-neutral-100">
                    <td className="whitespace-nowrap px-3 py-2">
                      {new Date(h.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                    </td>
                    <td className="px-3 py-2">
                      {h.program}
                      {!h.completed && <span className="ml-1 text-xs text-neutral-400">(partial)</span>}
                    </td>
                    <td className="px-3 py-2 tabular-nums">{h.minutes}</td>
                    <td className="whitespace-nowrap px-3 py-2">
                      {h.painBefore} → <span className={h.painAfter > h.painBefore ? 'text-rose-600' : 'text-emerald-600'}>{h.painAfter}</span>
                    </td>
                    <td className="px-3 py-2 text-neutral-600">{h.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
