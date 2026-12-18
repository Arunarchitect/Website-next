'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

export type Gender = 'female' | 'male';

/* ------------------------------------------------------------------ */
/* Skeleton model                                                      */
/* Angles are absolute, in degrees, SVG coords (y down):               */
/*   0 = right, 90 = down, 180 = left, -90 = up. Figure faces right.   */
/* ------------------------------------------------------------------ */

interface Pose {
  hx: number; // hip x
  hy: number; // hip y
  t: number; // torso: hip -> shoulder
  arch?: number; // spine curve (+ = bulge to the front-up side of torso normal)
  hd?: number; // head direction from shoulder (default = t)
  ua: number; // near upper arm
  fa: number; // near forearm
  ua2?: number; // far upper arm
  fa2?: number; // far forearm
  th: number; // near thigh
  sh: number; // near shin
  th2?: number; // far thigh
  sh2?: number; // far shin
  ft?: number; // near foot
  ft2?: number; // far foot
}

type Full = Required<Pose>;

interface Pt {
  x: number;
  y: number;
}

interface Joints {
  hip: Pt;
  sho: Pt;
  neck: Pt;
  head: Pt;
  el1: Pt;
  hn1: Pt;
  el2: Pt;
  hn2: Pt;
  kn1: Pt;
  an1: Pt;
  ft1: Pt;
  kn2: Pt;
  an2: Pt;
  ft2: Pt;
  f: Full;
}

interface Anim {
  a: Pose;
  b: Pose;
  /** hold: A at rest, B while working. cycle: oscillate A<->B while working */
  motion: 'hold' | 'cycle';
  period?: number;
  back?: (j: Joints) => ReactNode;
  front?: (j: Joints) => ReactNode;
}

const L = { torso: 40, neck: 5, head: 13, headR: 8, ua: 22, fa: 20, th: 26, sh: 26, ft: 9 };

const dir = (a: number): Pt => {
  const r = (a * Math.PI) / 180;
  return { x: Math.cos(r), y: Math.sin(r) };
};
const add = (p: Pt, a: number, l: number): Pt => {
  const v = dir(a);
  return { x: p.x + v.x * l, y: p.y + v.y * l };
};
const pts = (...p: Pt[]) => p.map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(' ');

function full(p: Pose): Full {
  const ft = p.ft ?? p.sh - 90;
  return {
    hx: p.hx,
    hy: p.hy,
    t: p.t,
    arch: p.arch ?? 0,
    hd: p.hd ?? p.t,
    ua: p.ua,
    fa: p.fa,
    ua2: p.ua2 ?? p.ua,
    fa2: p.fa2 ?? p.fa,
    th: p.th,
    sh: p.sh,
    th2: p.th2 ?? p.th,
    sh2: p.sh2 ?? p.sh,
    ft,
    ft2: p.ft2 ?? (p.sh2 !== undefined ? p.sh2 - 90 : ft),
  };
}

function lerpPose(a: Full, b: Full, k: number): Full {
  const out = {} as Full;
  (Object.keys(a) as (keyof Full)[]).forEach((key) => {
    out[key] = a[key] + (b[key] - a[key]) * k;
  });
  return out;
}

function solve(f: Full): Joints {
  const hip = { x: f.hx, y: f.hy };
  const sho = add(hip, f.t, L.torso);
  const el1 = add(sho, f.ua, L.ua);
  const el2 = add(sho, f.ua2, L.ua);
  const kn1 = add(hip, f.th, L.th);
  const kn2 = add(hip, f.th2, L.th);
  const an1 = add(kn1, f.sh, L.sh);
  const an2 = add(kn2, f.sh2, L.sh);
  return {
    hip,
    sho,
    neck: add(sho, f.hd, L.neck),
    head: add(sho, f.hd, L.head),
    el1,
    hn1: add(el1, f.fa, L.fa),
    el2,
    hn2: add(el2, f.fa2, L.fa),
    kn1,
    an1,
    ft1: add(an1, f.ft, L.ft),
    kn2,
    an2,
    ft2: add(an2, f.ft2, L.ft),
    f,
  };
}

/* ------------------------------------------------------------------ */
/* Props                                                               */
/* ------------------------------------------------------------------ */

const bag = (j: Joints) => (
  <g>
    <path
      d={`M ${j.hn1.x - 3} ${j.hn1.y + 2} Q ${j.hn1.x} ${j.hn1.y - 3} ${j.hn1.x + 3} ${j.hn1.y + 2}`}
      fill="none"
      stroke="#92400e"
      strokeWidth={1.5}
    />
    <rect x={j.hn1.x - 7} y={j.hn1.y + 2} width={14} height={11} rx={2} fill="#fde68a" stroke="#92400e" strokeWidth={1.5} />
  </g>
);

const stick = (j: Joints) => {
  const back = j.f.t - 90;
  const a = add(add(j.hip, j.f.t, -8), back, 7);
  const b = add(add(j.sho, j.f.t, 24), back, 7);
  return <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#b45309" strokeWidth={3} strokeLinecap="round" />;
};

const chair = () => (
  <g stroke="#94a3b8" strokeWidth={3} strokeLinecap="round" fill="none">
    <line x1={56} y1={118} x2={90} y2={118} />
    <line x1={59} y1={118} x2={59} y2={140} />
    <line x1={87} y1={118} x2={87} y2={140} />
    <line x1={57} y1={118} x2={53} y2={86} />
  </g>
);

const band = (j: Joints) => (
  <g>
    <line x1={36} y1={32} x2={36} y2={140} stroke="#94a3b8" strokeWidth={4} strokeLinecap="round" />
    <line x1={36} y1={62} x2={j.hn1.x} y2={j.hn1.y} stroke="#ef4444" strokeWidth={2} strokeLinecap="round" />
  </g>
);

/* ------------------------------------------------------------------ */
/* Animations per exercise id                                          */
/* ------------------------------------------------------------------ */

const ANIMS: Record<string, Anim> = {
  breathing: {
    motion: 'hold',
    a: { hx: 130, hy: 132, t: 180, arch: 0, ua: -20, fa: 15, th: -50, sh: 80 },
    b: { hx: 130, hy: 132, t: 180, arch: -4, ua: -27, fa: 12, th: -50, sh: 80 },
  },
  'pelvic-tilt': {
    motion: 'hold',
    a: { hx: 130, hy: 132, t: 180, arch: -3, ua: 3, fa: 0, th: -50, sh: 80 },
    b: { hx: 130, hy: 133, t: 180, arch: 1, ua: 3, fa: 0, th: -48, sh: 80 },
  },
  'cat-camel': {
    motion: 'cycle',
    period: 5,
    a: { hx: 90, hy: 112, t: -20, arch: 9, hd: 40, ua: 90, fa: 90, th: 90, sh: 180, ft: 180 },
    b: { hx: 90, hy: 112, t: -20, arch: -7, hd: -45, ua: 90, fa: 90, th: 90, sh: 180, ft: 180 },
  },
  'curl-up': {
    motion: 'hold',
    a: { hx: 130, hy: 132, t: 180, ua: 5, fa: -5, th: 0, sh: 0, ft: -80, th2: -50, sh2: 80 },
    b: { hx: 130, hy: 132, t: 185, hd: 198, ua: 12, fa: 0, th: 0, sh: 0, ft: -80, th2: -50, sh2: 80 },
  },
  'side-plank-knees': {
    motion: 'hold',
    a: { hx: 96, hy: 137, t: -26, hd: -26, ua: 92, fa: 0, ua2: 139, fa2: 194, th: 182, sh: 205, ft: 205 },
    b: { hx: 95, hy: 130.4, t: -17, hd: -17, ua: 90, fa: 0, ua2: 148, fa2: 203, th: 163, sh: 200, ft: 200 },
  },
  'bird-dog': {
    motion: 'hold',
    a: { hx: 90, hy: 112, t: -20, ua: 90, fa: 90, th: 90, sh: 180, ft: 180, th2: 90, sh2: 180, ft2: 180 },
    b: { hx: 90, hy: 112, t: -20, hd: -25, ua: -8, fa: -8, ua2: 90, fa2: 90, th: 90, sh: 180, ft: 180, th2: 178, sh2: 178, ft2: 90 },
  },
  'dead-bug': {
    motion: 'hold',
    a: { hx: 130, hy: 132, t: 180, ua: -90, fa: -90, ua2: -90, fa2: -90, th: -90, sh: 0, ft: -90, th2: -90, sh2: 0, ft2: -90 },
    b: { hx: 130, hy: 132, t: 180, ua: 195, fa: 190, ua2: -90, fa2: -90, th: -90, sh: 0, ft: -90, th2: -12, sh2: -8, ft2: -95 },
  },
  'glute-bridge': {
    motion: 'hold',
    a: { hx: 130, hy: 132, t: 180, hd: 180, ua: 3, fa: 0, th: -60, sh: 75, ft: -10 },
    b: { hx: 126.7, hy: 116, t: 156.4, hd: 180, ua: 3, fa: 0, th: -23.6, sh: 92, ft: -5 },
  },
  'plank-knees': {
    motion: 'hold',
    a: { hx: 95, hy: 137, t: -28.5, hd: -28, ua: 90, fa: 0, th: 182, sh: 180, ft: 180 },
    b: { hx: 94.7, hy: 129.8, t: -18.4, hd: -18, ua: 90, fa: 0, th: 161.6, sh: 180, ft: 180 },
  },
  clamshell: {
    motion: 'hold',
    a: { hx: 120, hy: 126, t: 180, ua: 200, fa: -75, th: 20, sh: 165, ft: 165, th2: 20, sh2: 165, ft2: 165 },
    b: { hx: 120, hy: 126, t: 180, ua: 200, fa: -75, th: -15, sh: 139, ft: 139, th2: 20, sh2: 165, ft2: 165 },
  },
  'hip-hinge': {
    motion: 'cycle',
    period: 5,
    a: { hx: 110, hy: 86, t: -90, ua: 100, fa: -110, ua2: 120, fa2: 60, th: 88, sh: 92 },
    b: { hx: 96, hy: 89, t: -25, ua: 165, fa: -45, ua2: 185, fa2: 125, th: 75, sh: 78 },
    front: stick,
  },
  'sit-to-stand': {
    motion: 'cycle',
    period: 5,
    a: { hx: 100, hy: 86, t: -90, ua: 120, fa: -20, th: 80, sh: 91 },
    b: { hx: 80, hy: 114, t: -65, ua: 145, fa: 5, th: 0, sh: 92 },
    back: chair,
  },
  'floor-pickup': {
    motion: 'cycle',
    period: 6,
    a: { hx: 100, hy: 86, t: -90, ua: 90, fa: 90, th: 82, sh: 92 },
    b: { hx: 84, hy: 110, t: -45, ua: 90, fa: 90, th: 8, sh: 98 },
    front: bag,
  },
  'suitcase-carry': {
    motion: 'cycle',
    period: 1.4,
    a: { hx: 100, hy: 87, t: -88, ua: 92, fa: 90, ua2: 75, fa2: 65, th: 78, sh: 95, th2: 102, sh2: 85 },
    b: { hx: 100, hy: 87, t: -88, ua: 92, fa: 90, ua2: 105, fa2: 115, th: 102, sh: 85, th2: 78, sh2: 95 },
    front: bag,
  },
  pallof: {
    motion: 'hold',
    a: { hx: 100, hy: 86, t: -90, ua: 100, fa: -15, th: 85, sh: 95 },
    b: { hx: 100, hy: 86, t: -90, ua: -2, fa: -2, th: 85, sh: 95 },
    back: band,
  },
  walk: {
    motion: 'cycle',
    period: 1.2,
    a: { hx: 100, hy: 87, t: -88, ua: 105, fa: 110, ua2: 75, fa2: 65, th: 78, sh: 95, th2: 102, sh2: 85 },
    b: { hx: 100, hy: 87, t: -88, ua: 75, fa: 65, ua2: 105, fa2: 115, th: 102, sh: 85, th2: 78, sh2: 95 },
  },
};

export const hasFigure = (id: string) => id in ANIMS;

/* ------------------------------------------------------------------ */
/* Drawing                                                             */
/* ------------------------------------------------------------------ */

const ease = (x: number) => (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, x)))) / 2;

function Hair({ j, gender, color }: { j: Joints; gender: Gender; color: string }) {
  const c = j.head;
  const hd = j.f.hd;
  const r = L.headR + 0.5;
  const arc = (from: number, to: number) => {
    const p1 = add(c, from, r);
    const p2 = add(c, to, r);
    return `M ${p1.x} ${p1.y} A ${r} ${r} 0 0 1 ${p2.x} ${p2.y}`;
  };
  if (gender === 'male') {
    return <path d={arc(hd - 85, hd + 25)} fill="none" stroke={color} strokeWidth={3.5} strokeLinecap="round" />;
  }
  const p0 = add(c, hd - 60, 7);
  const cp = add(c, hd - 85, 18);
  const e = add(c, hd - 125, 20);
  return (
    <g fill="none" stroke={color} strokeLinecap="round">
      <path d={arc(hd - 100, hd + 35)} strokeWidth={3.5} />
      <path d={`M ${p0.x} ${p0.y} Q ${cp.x} ${cp.y} ${e.x} ${e.y}`} strokeWidth={4} />
    </g>
  );
}

function Figure({ j, gender, anim }: { j: Joints; gender: Gender; anim: Anim }) {
  const near = '#1f2937';
  const far = '#9ca3af';
  const w = 4;
  const n = dir(j.f.t - 90);
  const mid = { x: (j.hip.x + j.sho.x) / 2, y: (j.hip.y + j.sho.y) / 2 };
  const ctrl = { x: mid.x + n.x * j.f.arch * 2, y: mid.y + n.y * j.f.arch * 2 };

  return (
    <g strokeLinecap="round" strokeLinejoin="round" fill="none">
      {anim.back?.(j)}
      {/* far limbs */}
      <polyline points={pts(j.hip, j.kn2, j.an2, j.ft2)} stroke={far} strokeWidth={w} />
      <polyline points={pts(j.sho, j.el2, j.hn2)} stroke={far} strokeWidth={w} />
      {/* torso + head */}
      <path d={`M ${j.hip.x} ${j.hip.y} Q ${ctrl.x} ${ctrl.y} ${j.sho.x} ${j.sho.y}`} stroke={near} strokeWidth={w + 1} />
      <line x1={j.sho.x} y1={j.sho.y} x2={j.neck.x} y2={j.neck.y} stroke={near} strokeWidth={w} />
      <circle cx={j.head.x} cy={j.head.y} r={L.headR} fill="#ffffff" stroke={near} strokeWidth={2.5} />
      <Hair j={j} gender={gender} color={near} />
      {/* near limbs */}
      <polyline points={pts(j.hip, j.kn1, j.an1, j.ft1)} stroke={near} strokeWidth={w} />
      <polyline points={pts(j.sho, j.el1, j.hn1)} stroke={near} strokeWidth={w} />
      {anim.front?.(j)}
    </g>
  );
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

interface Props {
  exId: string;
  gender: Gender;
  /** loop: endless demo. live: follows the workout timer */
  mode: 'loop' | 'live';
  /** live: true during a work phase */
  active?: boolean;
  /** live: false freezes the figure */
  running?: boolean;
  /** mirror for the second side */
  flip?: boolean;
  className?: string;
}

export function WorkoutFigure({ exId, gender, mode, active = false, running = true, flip = false, className }: Props) {
  const [k, setK] = useState(0);
  const st = useRef({ blend: 0, phase: 0, t: 0, last: 0 });
  const exRef = useRef(exId);
  const activeRef = useRef(active);
  const runningRef = useRef(running);

  activeRef.current = active;
  runningRef.current = running;

  useEffect(() => {
    if (exRef.current !== exId) {
      exRef.current = exId;
      st.current.t = 0;
      st.current.phase = 0;
    }
  }, [exId]);

  useEffect(() => {
    let raf = 0;
    const loop = (now: number) => {
      const s = st.current;
      const dt = s.last ? Math.min(0.1, (now - s.last) / 1000) : 0;
      s.last = now;
      const anim = ANIMS[exRef.current];
      if (anim) {
        const cycle = anim.motion === 'cycle';
        const period = anim.period ?? 4;
        if (mode === 'loop') {
          s.t += dt;
          if (cycle) {
            s.blend = (1 - Math.cos((2 * Math.PI * s.t) / period)) / 2;
          } else {
            const x = s.t % 4.2;
            s.blend = x < 1 ? ease(x) : x < 2.6 ? 1 : x < 3.6 ? 1 - ease(x - 2.6) : 0;
          }
        } else if (runningRef.current) {
          if (cycle && activeRef.current) {
            s.phase += dt;
            s.blend = (1 - Math.cos((2 * Math.PI * s.phase) / period)) / 2;
          } else {
            const target = !cycle && activeRef.current ? 1 : 0;
            s.blend += (target - s.blend) * Math.min(1, dt * 4);
            if (!activeRef.current) s.phase = 0;
          }
        }
      }
      setK((prev) => (Math.abs(prev - s.blend) > 0.002 ? s.blend : prev));
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [mode]);

  const anim = ANIMS[exId];
  if (!anim) return null;
  const j = solve(lerpPose(full(anim.a), full(anim.b), k));

  return (
    <svg viewBox="20 15 180 135" className={className} role="img" aria-label="Exercise demonstration">
      <line x1={20} y1={141} x2={200} y2={141} stroke="#d1d5db" strokeWidth={2} />
      <g transform={flip ? 'translate(220 0) scale(-1 1)' : undefined}>
        <Figure j={j} gender={gender} anim={anim} />
      </g>
    </svg>
  );
}
