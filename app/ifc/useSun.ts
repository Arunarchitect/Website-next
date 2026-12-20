"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  addMonths,
  loadSite,
  PLAY_STEP,
  PLAY_TICK,
  saveSite,
  siteDefault,
  SOURCE_DEFAULT,
  sunDefault,
  sunTimes,
} from "./sun";
import type { SunSite, SunSource, SunState } from "./sun";

export function useSun(fileName: string) {
  const [sun, setSun] = useState<SunState>(sunDefault);
  const [source, setSource] = useState<SunSource>(SOURCE_DEFAULT);
  const sunRef = useRef(sun); // the render loop reads this
  const ifcRef = useRef<Partial<SunSite>>({});

  const put = useCallback((patch: Partial<SunState>) => {
    sunRef.current = { ...sunRef.current, ...patch };
    setSun(sunRef.current);
  }, []);

  // Values set by hand win, then the IFC's, then the defaults.
  const resolve = useCallback(() => {
    const ifc = ifcRef.current;
    const saved = loadSite(fileName);
    put({ ...siteDefault(), ...ifc, ...saved });
    const from = (k: "lat" | "front") =>
      saved[k] !== undefined ? "saved" : ifc[k] !== undefined ? "ifc" : "default";
    setSource({ place: from("lat"), north: from("front") });
  }, [fileName, put]);

  const setIfcSite = useCallback(
    (site: Partial<SunSite>) => {
      ifcRef.current = site;
      resolve();
    },
    [resolve],
  );
  const updateSite = useCallback(
    (site: Partial<SunSite>) => {
      put(site); // also works when storage is blocked
      saveSite(fileName, site);
      setSource((s) => ({
        place: site.lat !== undefined ? "saved" : s.place,
        north: site.front !== undefined ? "saved" : s.north,
      }));
    },
    [fileName, put],
  );
  const resetSite = useCallback(() => {
    saveSite(fileName, null);
    resolve();
  }, [fileName, resolve]);

  // Play: run from sunrise to sunset, then start again (on the next month, if "months" is on).
  const { on, playing } = sun;
  useEffect(() => {
    if (!on || !playing) return;
    const timer = setInterval(() => {
      const s = sunRef.current;
      const t = sunTimes(s) ?? { rise: 0, set: 1439 };
      const next = s.minutes + PLAY_STEP;
      if (next <= t.set && next >= t.rise) return put({ minutes: next });
      if (next > t.set && s.months) {
        const day = addMonths(s.day, 1);
        const nt = sunTimes({ ...s, day }) ?? { rise: 0, set: 1439 };
        return put({ day, minutes: Math.ceil(nt.rise) });
      }
      put({ minutes: Math.ceil(t.rise) });
    }, PLAY_TICK);
    return () => clearInterval(timer);
  }, [on, playing, put]);

  return { sun, sunRef, source, updateSun: put, updateSite, resetSite, setIfcSite };
}
