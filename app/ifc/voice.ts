// Reads labels aloud with the browser's own speech (no server, no key).
import type { LabelInfo } from "./explain";

// ---------- Tuning ----------
// false = voices on this device first. true = online voices first: they sound more natural in
// some browsers, but the label text is sent to the browser maker's speech service.
const PREFER_ONLINE = false;
const RATE = 1; // speed: 0.8 slower, 1.2 faster
const PITCH = 1.05;
const STORE_KEY = "ifc-voice";

// Browsers don't say whether a voice is female, so go by the known names.
const FEMALE =
  /female|zira|heera|neerja|hazel|susan|aria|jenny|michelle|sonia|libby|natasha|clara|linda|catherine|samantha|veena|karen|moira|tessa|fiona|victoria|serena|google us english/i;
const MALE =
  /\bmale\b|david|mark|ravi|prabhat|george|james|daniel|rishi|guy|ryan|william|liam|alex|fred|aaron|arthur|gordon/i;

function pickVoice(): SpeechSynthesisVoice | null {
  const score = (v: SpeechSynthesisVoice) => {
    const lang = v.lang.replace("_", "-");
    return (
      (FEMALE.test(v.name) ? 100 : MALE.test(v.name) ? -100 : 0) +
      (v.localService !== PREFER_ONLINE ? 50 : 0) +
      (lang === "en-IN" ? 10 : lang === navigator.language ? 8 : 0)
    );
  };
  const english = window.speechSynthesis.getVoices().filter((v) => /^en/i.test(v.lang));
  return english.sort((a, b) => score(b) - score(a))[0] ?? null;
}

// ---------- Words ----------
// "DiningChair_0.45x0.45x0.9" -> "Dining Chair", "W_1.55x1.3_2P_SL" -> ""
export function speakableName(title: string): string {
  return title
    .split(/[\s_]+/)
    .filter((t) => t && !/\d/.test(t) && (t === "WC" || !/^[A-Z]{1,3}$/.test(t)))
    .join(" ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\s+-\s+/g, ", ")
    .trim();
}

export function speechFor(info: LabelInfo, count = 1, short = false): string {
  const name = speakableName(info.title);
  const same = !info.kind || name.toLowerCase().includes(info.kind.toLowerCase());
  const parts = [name ? (same ? name : `${name}, ${info.kind.toLowerCase()}`) : info.kind || "Object"];
  if (!short) {
    if (count > 1) parts.push(`${count} of these in view`);
    for (const [k, v] of info.rows) {
      if (k === "About") parts.push(v);
      else if (k === "Material") parts.push(`Material: ${v.replace(/[_-]+/g, " ")}`);
      else {
        const size = v.replace(/×/g, "by").replace(/\bm\b/g, "metres");
        parts.push(k === "Size" ? size : `${k}: ${size}`);
      }
    }
  }
  return parts.map((p) => p.replace(/[.…\s]+$/, "")).join(". ") + ".";
}

// ---------- Voice ----------
export function createVoice(signal: AbortSignal) {
  const synth = "speechSynthesis" in window ? window.speechSynthesis : null;
  let on = !!synth;
  try {
    if (localStorage.getItem(STORE_KEY) === "off") on = false;
  } catch {
    /* storage blocked: start with the speaker on */
  }
  let current: SpeechSynthesisUtterance | null = null; // kept, or Chrome may drop its events
  let giveUpAt = 0;
  let primed = false;

  function stop() {
    if (!current) return;
    current = null;
    synth?.cancel();
  }
  signal.addEventListener("abort", stop);
  window.addEventListener("pagehide", stop, { signal });
  synth?.getVoices(); // some browsers load the list only after the first request

  return {
    available: !!synth,
    get on() {
      return on;
    },
    // Still reading. Gives up after a while, because some browsers never report the end.
    get busy() {
      if (current && performance.now() > giveUpAt) stop();
      return !!current;
    },
    set(next: boolean) {
      on = next && !!synth;
      if (!on) stop();
      try {
        localStorage.setItem(STORE_KEY, on ? "on" : "off");
      } catch {
        /* not remembered */
      }
    },
    // Call inside a tap: iPhones only allow speech that first started from one.
    prime() {
      if (!synth || !on || primed) return;
      primed = true;
      const u = new SpeechSynthesisUtterance(" ");
      u.volume = 0;
      synth.speak(u);
    },
    say(text: string) {
      stop();
      if (!synth || !on || !text) return;
      const u = new SpeechSynthesisUtterance(text);
      const voice = pickVoice();
      if (voice) u.voice = voice;
      u.lang = voice?.lang ?? "en-IN";
      u.rate = RATE;
      u.pitch = PITCH;
      const finish = () => {
        if (current === u) current = null;
      };
      u.onend = finish;
      u.onerror = finish;
      current = u;
      giveUpAt = performance.now() + 4000 + (text.length * 130) / RATE;
      synth.speak(u);
    },
    stop,
  };
}
