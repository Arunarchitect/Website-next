"use client";

// Legend of the strip and track lights: line style, how many, and their length in total and by space.
import { Fragment, useMemo } from "react";
import { LINEAR, LINEAR_KINDS, linearRows, linearTotal, linearTypes } from "./linear";
import type { LinearData, LinearKind } from "./linear";

const Line = ({ kind }: { kind: LinearKind }) => {
  const { rgb, dash, width } = LINEAR[kind];
  return (
    <svg className="ifc-linear-key" viewBox="0 0 28 10" aria-hidden="true">
      <rect width="28" height="10" rx="2" fill="#fff" />
      <path d="M2 5h24" stroke={`rgb(${rgb})`} strokeWidth={width * 4} strokeDasharray={dash.map((d) => d * 3).join(" ")} />
    </svg>
  );
};

export default function LinearLegend({ data, lengths }: { data: LinearData; lengths: boolean }) {
  const { total, rows, kinds, rough } = useMemo(() => {
    const total = linearTotal(data);
    return {
      total,
      rows: linearRows(data),
      kinds: LINEAR_KINDS.filter((k) => total[k].n),
      rough: data.lights.some((l) => !l.sure),
    };
  }, [data]);

  return (
    <div className="ifc-linear">
      {kinds.map((k) => {
        const types = linearTypes(data, k);
        return (
          <div key={k}>
            <div className="ifc-linear-kind">
              <Line kind={k} />
              <span>
                {LINEAR[k].label} <small>×{total[k].n}</small>
              </span>
              {lengths && <b>{total[k].length.toFixed(2)} m</b>}
            </div>
            {lengths &&
              types.length > 1 &&
              types.map((t) => (
                <div className="ifc-linear-type" key={t.name}>
                  <span>
                    {t.name} ×{t.n}
                  </span>
                  <span>{t.length.toFixed(2)} m</span>
                </div>
              ))}
          </div>
        );
      })}
      {lengths && (
        <details>
          <summary>Length by space</summary>
          <table>
            <thead>
              <tr>
                <th scope="col">Metres</th>
                {kinds.map((k) => (
                  <th scope="col" key={k}>
                    {LINEAR[k].label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ space, sum }, i) => (
                <Fragment key={space.id}>
                  {space.storey && space.storey !== rows[i - 1]?.space.storey && (
                    <tr className="ifc-linear-storey">
                      <th scope="colgroup" colSpan={kinds.length + 1}>
                        {space.storey}
                      </th>
                    </tr>
                  )}
                  <tr>
                    <th scope="row">{space.name}</th>
                    {kinds.map((k) => (
                      <td key={k}>{sum[k].n ? sum[k].length.toFixed(2) : "–"}</td>
                    ))}
                  </tr>
                </Fragment>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Total</th>
                {kinds.map((k) => (
                  <td key={k}>{total[k].length.toFixed(2)}</td>
                ))}
              </tr>
            </tfoot>
          </table>
        </details>
      )}
      {lengths && rough && <div className="ifc-meta">~ marks bent lights without a Length property: only their longest side is known.</div>}
    </div>
  );
}
