// app/bills/feeQuotePdf.ts — one-page fee quotation PDF for a single fee method
// from "Compare fee methods". Built in the browser with jsPDF + autotable.
// jsPDF's standard fonts have no ₹ glyph, so amounts are written "Rs. 1,23,456.00".

export interface QuoteStage { stage_name: string; fee_percentage: string | number; instalment_amount: string | number }
export interface FeeQuoteInput {
  organisation?: string;
  project: string;
  client?: string;
  location?: string;
  method: string;            // "% of project value" | "Quantity × rate" | "Hourly"
  templateName: string;
  basis: string;             // e.g. "Rs. 2,70,00,000.00 × 5%"
  currency: string;
  baseFee: number;
  discountPct: number;
  discountAmt: number;
  finalFee: number;
  stages?: QuoteStage[];     // fixed-fee methods
  hourly?: {                 // hourly method
    hours: number;
    rate: number;            // blended rate per hour
    percentComplete?: number | null;
    spentSoFar?: number;     // cost of hours logged, before discount
    loggedHours?: number;    // hours logged so far
  };
  validDays?: number;
}

const fmt = (v: number, cur = "INR") => {
  const n = Number(v || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return cur === "INR" ? `Rs. ${n}` : `${cur} ${n}`;
};
const today = () => new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
const safe = (s: string) => s.replace(/[^A-Za-z0-9 _-]/g, "").trim().replace(/\s+/g, "-") || "quote";

export async function downloadFeeQuote(q: FeeQuoteInput) {
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;

  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const W = 210, ML = 18, MR = 18, CW = W - ML - MR;
  const DARK: [number, number, number] = [17, 24, 39];
  const MID: [number, number, number] = [75, 85, 99];
  const LIGHT: [number, number, number] = [156, 163, 175];
  const AMBER: [number, number, number] = [180, 83, 9];
  let y = 20;

  // header
  doc.setFont("helvetica", "bold"); doc.setFontSize(16); doc.setTextColor(...DARK);
  doc.text("Fee Quotation", ML, y);
  doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(...MID);
  doc.text(`Date: ${today()}`, W - MR, y, { align: "right" });
  if (q.organisation) { y += 6; doc.text(q.organisation, ML, y); }
  y += 4;
  doc.setDrawColor(...AMBER); doc.setLineWidth(0.6); doc.line(ML, y, W - MR, y);
  y += 8;

  // to / project
  const info: [string, string][] = [
    ["Client", q.client || "—"],
    ["Project", q.project],
    ...(q.location ? [["Location", q.location] as [string, string]] : []),
    ["Fee method", `${q.method} (${q.templateName})`],
    ["Fee basis", q.basis],
  ];
  doc.setFontSize(9.5);
  for (const [k, v] of info) {
    doc.setFont("helvetica", "bold"); doc.setTextColor(...MID); doc.text(k, ML, y);
    doc.setFont("helvetica", "normal"); doc.setTextColor(...DARK);
    const lines = doc.splitTextToSize(v, CW - 32);
    doc.text(lines, ML + 32, y);
    y += 5.5 * lines.length;
  }
  y += 4;

  // fee summary
  autoTable(doc, {
    startY: y,
    margin: { left: ML, right: MR },
    theme: "plain",
    styles: { fontSize: 10, cellPadding: 2.5, textColor: DARK },
    columnStyles: { 1: { halign: "right" } },
    body: [
      ["Base fee", fmt(q.baseFee, q.currency)],
      ...(q.discountAmt > 0 ? [[`Discount (${q.discountPct}%)`, `- ${fmt(q.discountAmt, q.currency)}`]] : []),
    ],
    foot: [[
      !q.hourly ? "Total fee"
        : q.hourly.percentComplete && q.hourly.loggedHours && Math.abs(q.hourly.hours - q.hourly.loggedHours) < 0.05
          ? "Fee for work to date" : "Estimated fee",
      { content: fmt(q.finalFee, q.currency), styles: { halign: "right" } },
    ]],
    footStyles: { fontStyle: "bold", fontSize: 11, textColor: DARK, fillColor: [255, 251, 235] },
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = (doc as any).lastAutoTable.finalY + 8;

  // payment terms
  doc.setFont("helvetica", "bold"); doc.setFontSize(10.5); doc.setTextColor(...DARK);
  if (!q.hourly) { doc.text("Payment stages", ML, y); y += 3; } else { y -= 6; }

  if (q.hourly) {
    const h = q.hourly;
    const hrs = (v: number) => `${v.toLocaleString("en-IN", { maximumFractionDigits: 1 })} h`;
    const pc = (v: number) => `${v.toLocaleString("en-IN", { maximumFractionDigits: 1 })}%`;
    const after = (v: number) => v * (1 - (q.discountPct || 0) / 100);
    const head = { fillColor: [243, 244, 246] as [number, number, number], textColor: DARK, fontStyle: "bold" as const };
    const grid = { fontSize: 9.5, cellPadding: 2.5, textColor: DARK, lineColor: [229, 231, 235] as [number, number, number] };

    // rate & quoted hours
    autoTable(doc, {
      startY: y + 2,
      margin: { left: ML, right: MR },
      theme: "grid",
      headStyles: head,
      styles: grid,
      columnStyles: { 1: { halign: "right" } },
      head: [["Billing basis", ""]],
      body: [
        ["Billed on", "Actual hours worked"],
        ["Team rate (blended by role)", `${fmt(h.rate, q.currency)} / h`],
        ["Hours in this estimate", hrs(h.hours)],
        ...(q.discountPct > 0 ? [["Discount", pc(q.discountPct)]] : []),
      ],
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    y = (doc as any).lastAutoTable.finalY + 8;

    // progress → estimate at completion
    const pct = h.percentComplete ?? null;
    if (pct && pct > 0 && h.loggedHours && h.spentSoFar !== undefined) {
      const f = 100 / pct;
      const totH = h.loggedHours * f;
      const totC = h.spentSoFar * f;
      const remH = Math.max(totH - h.loggedHours, 0);
      const remC = Math.max(totC - h.spentSoFar, 0);
      doc.setFont("helvetica", "bold"); doc.setFontSize(10.5); doc.setTextColor(...DARK);
      doc.text("Progress and estimate at completion", ML, y);

      // progress bar
      y += 5;
      const barW = CW - 30, barH = 4.5, filled = Math.min(Math.max(pct, 0), 100) / 100;
      doc.setFillColor(229, 231, 235);
      doc.roundedRect(ML, y, barW, barH, 2, 2, "F");
      if (filled > 0) {
        doc.setFillColor(...AMBER);
        doc.roundedRect(ML, y, Math.max(barW * filled, barH), barH, 2, 2, "F");
      }
      doc.setFont("helvetica", "bold"); doc.setFontSize(10); doc.setTextColor(...DARK);
      doc.text(`${pc(pct)} complete`, W - MR, y + 3.6, { align: "right" });
      doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(...LIGHT);
      doc.text("0%", ML, y + barH + 3.5);
      doc.text("100%", ML + barW, y + barH + 3.5, { align: "right" });
      y += barH + 4;

      autoTable(doc, {
        startY: y + 3,
        margin: { left: ML, right: MR },
        theme: "grid",
        headStyles: head,
        styles: grid,
        columnStyles: { 1: { halign: "right" }, 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" } },
        head: [["", "Progress", "Hours", "Amount", q.discountPct > 0 ? `After ${pc(q.discountPct)} discount` : "Amount"]],
        body: [
          ["Work done to date", pc(pct), hrs(h.loggedHours), fmt(h.spentSoFar, q.currency), fmt(after(h.spentSoFar), q.currency)],
          ["Remaining (estimated)", pc(Math.max(100 - pct, 0)), hrs(remH), fmt(remC, q.currency), fmt(after(remC), q.currency)],
        ],
        foot: [[
          "Estimated total at 100%",
          { content: "100%", styles: { halign: "right" } },
          { content: hrs(totH), styles: { halign: "right" } },
          { content: fmt(totC, q.currency), styles: { halign: "right" } },
          { content: fmt(after(totC), q.currency), styles: { halign: "right" } },
        ]],
        footStyles: { fontStyle: "bold", textColor: DARK, fillColor: [255, 251, 235] },
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      y = (doc as any).lastAutoTable.finalY + 6;
      doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(...MID);
      const w = doc.splitTextToSize(
        `Estimate at completion = work to date ÷ ${pc(pct)} complete, at the team's current mix of people and rates. ` +
        "Invoices are raised periodically for the hours actually worked; the final amount follows the actual hours.",
        CW,
      );
      doc.text(w, ML, y); y += 4.2 * w.length;
    } else {
      doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(...MID);
      const w = doc.splitTextToSize(
        "Invoices are raised periodically for the hours actually worked; the final amount follows the actual hours.", CW);
      doc.text(w, ML, y); y += 4.6 * w.length;
    }
  } else {
    autoTable(doc, {
      startY: y + 2,
      margin: { left: ML, right: MR },
      theme: "grid",
      headStyles: { fillColor: [243, 244, 246], textColor: DARK, fontStyle: "bold" },
      styles: { fontSize: 9.5, cellPadding: 2.5, textColor: DARK, lineColor: [229, 231, 235] },
      columnStyles: { 0: { cellWidth: 10, halign: "center" }, 2: { halign: "right", cellWidth: 24 }, 3: { halign: "right", cellWidth: 42 } },
      head: [["#", "Stage", "Share", "Amount"]],
      body: (q.stages ?? []).map((s, i) => [
        String(i + 1), s.stage_name, `${Number(s.fee_percentage)}%`, fmt(Number(s.instalment_amount), q.currency),
      ]),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    y = (doc as any).lastAutoTable.finalY + 6;
  }

  // footer notes
  y += 6;
  doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(...LIGHT);
  const notes = [
    `This quotation is valid for ${q.validDays ?? 30} days from the date above.`,
    "Taxes as applicable are extra.",
  ];
  for (const n of notes) { doc.text(n, ML, y); y += 4.5; }

  doc.save(`Fee-quote-${safe(q.project)}-${safe(q.templateName)}.pdf`);
}
