"use client";

// Space dashboard: area / volume / cost by zone and level, with the model in a small window.
// Same ?model=<id> / ?guest=<code> links as the 3D viewer, or open a local file.
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { downloadModel } from "../download";
import { setPendingFile, takePendingFile } from "../fileStore";
import {
  CostBlock,
  FilterBar,
  ShareBar,
  SiteForm,
  SpaceTable,
  StoreyStack,
  StoreyTable,
  Tiles,
  useStats,
  useTip,
  useOnly3d,
  useZoneColours,
  ZoneBars,
  ZoneTable,
} from "../StatsBlocks";
import type { ColorMap } from "../StatsBlocks";
import { readModel } from "../drawing";
import { readDemolishedIds } from "../ifc-utils";
import type { Api } from "../ifc-utils";
import { readStats } from "../stats";
import "../ifc.css";
import "../ifc-mobile.css";

const IfcViewer = dynamic(() => import("../IfcViewer"), { ssr: false });

function Card({ title, extra, children, wide }: { title: string; extra?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <section className={`st-card ${wide ? "wide" : ""}`}>
      <header>
        <h3>{title}</h3>
        {extra}
      </header>
      {children}
    </section>
  );
}

function Dashboard({ file, version }: { file: File; version: number }) {
  const [api, setApi] = useState<Api | null>(null);
  const [no3d, setNo3d] = useState(false); // this device can't show the 3D model
  useEffect(() => {
    let live = true;
    (async () => {
      const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
      const adapter = await gpu?.requestAdapter().catch(() => null);
      if (live && !adapter) setNo3d(true);
    })();
    return () => {
      live = false;
    };
  }, []);
  const load = useCallback(async () => {
    if (api) return api.stats();
    // Areas and costs are in the file itself, so they work without the 3D view.
    const text = await file.text();
    return readStats(readModel(text), () => null, new Set(readDemolishedIds(text)));
  }, [api, file]);
  const st = useStats(file.name, api || no3d ? load : null);
  const { data, s, calc } = st;
  const tip = useTip();
  const onShow = useCallback((ids: number[], iso: boolean) => api?.showIds(ids, iso), [api]);
  const onColors = useCallback((m: ColorMap | null) => api?.zoneColors(m), [api]);
  useZoneColours(calc, s, onColors);
  const isolate = useCallback((ids: number[] | null) => api?.isolate3d(ids), [api]);
  useOnly3d(calc, s, isolate);
  const viewerHref = `/ifc${typeof window !== "undefined" ? window.location.search : ""}`;

  return (
    <div className="st-dash-grid">
      <div className="st-dash-main">
        {!api && !data && <div className="st-card st-note">Loading the model…</div>}
        {st.err && <div className="st-card st-note">Could not read spaces: {st.err}</div>}
        {data && data.spaces.length === 0 && <div className="st-card st-note">No IfcSpace in this model. Add spaces in Bonsai to get area statistics.</div>}
        {data && s && calc && data.spaces.length > 0 && (
          <>
            <div className="st-sticky">
              <FilterBar data={data} s={s} calc={calc} patch={st.patch} patchF={st.patchF} />
            </div>
            <Tiles s={s} calc={calc} />
            <div className="st-cards">
              <Card title="Area by zone" extra={<small className="st-note">{s.filters.scheme}</small>}>
                <ShareBar s={s} calc={calc} tip={tip} />
                <ZoneBars s={s} calc={calc} onShow={onShow} patchF={st.patchF} tip={tip} />
              </Card>
              <Card title="Area by level">
                <StoreyStack s={s} calc={calc} onShow={onShow} tip={tip} />
                <StoreyTable s={s} calc={calc} onShow={onShow} />
              </Card>
            </div>
            <Card title="Cost estimate" wide>
              <CostBlock s={s} calc={calc} patchC={st.patchC} tip={tip} />
            </Card>
            <div className="st-cards">
              <Card title="Site & limits">
                <SiteForm data={data} s={s} calc={calc} patch={st.patch} patchL={st.patchL} />
                <small className="st-note">
                  {data.site.area
                    ? `Site area from the model (${data.site.source}). Type a value to override it here.`
                    : "No site area in the model: set Qto_SiteBaseQuantities.GrossArea on IfcSite in Bonsai, or type it here."}
                </small>
              </Card>
              <Card title="Zones table">
                <ZoneTable s={s} calc={calc} fileName={file.name} />
              </Card>
            </div>
            <Card title="Spaces" wide>
              <SpaceTable data={data} s={s} calc={calc} onShow={onShow} fileName={file.name} showCost />
            </Card>
          </>
        )}
      </div>

      <aside className="st-dash-model">
        <div className="st-model">
          <IfcViewer key={version} file={file} compact onApi={setApi} />
        </div>
        <div className="st-line">
          <button
            className="st-btn"
            onClick={() => {
              if (s?.only3d) st.patch({ only3d: false });
              api?.showAll();
            }}
          >
            Show all
          </button>
          <button className="st-btn" onClick={() => api?.fitAll()}>
            Fit
          </button>
          <Link className="st-btn" href={viewerHref} onClick={() => setPendingFile(file)}>
            3D viewer ↗
          </Link>
        </div>
        <small className="st-note">Tap a name to highlight it · ◎ shows only that · “Only these in 3D” follows the filters.</small>
      </aside>
      {tip.node}
    </div>
  );
}

function DashboardPage() {
  const sp = useSearchParams();
  const model = sp.get("model");
  const guest = sp.get("guest");
  const [file, setFile] = useState<File | null>(null);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [pct, setPct] = useState<number | null>(null);
  const [error, setError] = useState("");

  const open = (f: File) => {
    setError("");
    setFile(f);
    setVersion((v) => v + 1);
  };

  useEffect(() => {
    // The model already open in the viewer: no second download.
    const local = !model && !guest;
    const handed = takePendingFile(model, guest, local ? Infinity : undefined);
    if (handed) open(handed);
    if (handed || local) return;
    const ctrl = new AbortController();
    (async () => {
      setBusy(true);
      try {
        const next = await downloadModel({ model, guest }, ctrl.signal, setPct);
        if (!ctrl.signal.aborted) open(next);
      } catch (e) {
        if ((e as Error).name !== "AbortError") setError((e as Error).message);
      } finally {
        if (!ctrl.signal.aborted) setBusy(false);
      }
    })();
    return () => ctrl.abort();
  }, [model, guest]);

  const busyText = `Downloading model…${pct === null ? "" : ` ${pct}%`}`;

  return (
    <main className="st-dash st-root">
      <header className="st-dash-head">
        <div>
          <h1>Space dashboard</h1>
          <span className="st-note">{file ? `${file.name} · ${(file.size / 1048576).toFixed(1)} MB` : busy ? busyText : "Open an IFC file to begin"}</span>
        </div>
        <div className="st-line">
          {model && (
            <Link className="st-btn" href="/ifcmodels">
              All models
            </Link>
          )}
          {!guest && (
            <label className="st-btn primary ifc-file">
              Open IFC file
              <input
                type="file"
                accept=".ifc"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) open(f);
                  e.target.value = "";
                }}
              />
            </label>
          )}
        </div>
        {error && <span className="ifc-error">{error}</span>}
      </header>
      {file ? <Dashboard file={file} version={version} /> : <div className="st-empty">{busy ? busyText : "No model open."}</div>}
    </main>
  );
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <DashboardPage />
    </Suspense>
  );
}
