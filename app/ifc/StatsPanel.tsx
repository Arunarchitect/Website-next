"use client";

// Space stats in the viewer: a compact version of the dashboard (same settings, saved per file).
import Link from "next/link";
import { useState } from "react";
import type { ReactNode } from "react";
import {
  CostBlock,
  FilterBar,
  ShareBar,
  SiteForm,
  SpaceTable,
  StoreyStack,
  Tiles,
  useStats,
  useTip,
  useOnly3d,
  useZoneColours,
  ZoneBars,
} from "./StatsBlocks";
import type { ColorMap, ShowFn } from "./StatsBlocks";
import type { StatsData } from "./stats";
import { setPendingFile } from "./fileStore";

type Tab = "overview" | "zones" | "spaces" | "cost";

export default function StatsPanel({
  file,
  load,
  onShow,
  onShowAll,
  onColors,
  onIsolate,
  onClose,
}: {
  file: File;
  load: () => Promise<StatsData | null>;
  onShow: ShowFn;
  onShowAll: () => void;
  onColors: (m: ColorMap | null) => void;
  onIsolate: (ids: number[] | null) => void;
  onClose: () => void;
}) {
  const st = useStats(file.name, load);
  const { data, s, calc } = st;
  const [tab, setTab] = useState<Tab>("overview");
  const tip = useTip();
  useZoneColours(calc, s, onColors);
  useOnly3d(calc, s, onIsolate);

  const dashHref = `/ifc/dashboard${typeof window !== "undefined" ? window.location.search : ""}`;
  const shell = (body: ReactNode) => (
    <div className="ifc-secbar ifc-glass ifc-stats st-root">
      <div className="ifc-sec-head">
        <span>Space stats</span>
        <div className="ifc-sec-head-r">
          <button className="ifc-act ifc-x" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </div>
      </div>
      {body}
      {tip.node}
    </div>
  );

  if (st.err) return shell(<div className="st-note">Could not read spaces: {st.err}</div>);
  if (!data || !s || !calc) return shell(<div className="st-note">Reading spaces…</div>);
  if (data.spaces.length === 0) return shell(<div className="st-note">No IfcSpace in this model. Add spaces in Bonsai to get area statistics.</div>);

  return shell(
    <>
      <FilterBar data={data} s={s} calc={calc} patch={st.patch} patchF={st.patchF} />
      <div className="st-tabs">
        {(["overview", "zones", "spaces", "cost"] as Tab[]).map((t) => (
          <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
            {t[0].toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>

      {tab === "overview" && (
        <>
          <Tiles s={s} calc={calc} />
          <h4 className="st-h">Area by level</h4>
          <StoreyStack s={s} calc={calc} onShow={onShow} tip={tip} />
          <details className="st-details">
            <summary>Site &amp; limits</summary>
            <SiteForm data={data} s={s} calc={calc} patch={st.patch} patchL={st.patchL} />
          </details>
        </>
      )}
      {tab === "zones" && (
        <>
          <ShareBar s={s} calc={calc} tip={tip} />
          <ZoneBars s={s} calc={calc} onShow={onShow} patchF={st.patchF} tip={tip} />
        </>
      )}
      {tab === "spaces" && <SpaceTable data={data} s={s} calc={calc} onShow={onShow} fileName={file.name} />}
      {tab === "cost" && <CostBlock s={s} calc={calc} patchC={st.patchC} tip={tip} />}

      <div className="st-line end">
        <small className="st-note">Name: highlight · ◎: isolate</small>
        <button
          className="st-btn"
          onClick={() => {
            if (s.only3d) st.patch({ only3d: false });
            onShowAll();
          }}
        >
          Show all
        </button>
        <Link className="st-btn primary" href={dashHref} onClick={() => setPendingFile(file)}>
          Dashboard ↗
        </Link>
      </div>
    </>,
  );
}
