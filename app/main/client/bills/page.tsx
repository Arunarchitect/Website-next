// app/main/client/bills/page.tsx
// Client portal: the bills issued to this client, what is paid and what is left.
// Read-only. The API sends only issued bills on projects where the user is a client
// (feecalc/bill_views.py, MyBillsView).
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { billPdfUrl, call, downloadBill } from "@/app/bills/billsApi";
import "../styles.css";
import "./bills.css";

interface ClientBill {
  id: number;
  bill_number: string;
  bill_date: string;
  due_date: string | null;
  amount: string;
  currency: string;
  payment_status: "unpaid" | "partial" | "paid" | "";
  paid_amount: string;
  balance: string;
  project: number;
  project_name: string;
  /** what the bill is for: the fee stage or the bill's title */
  stage_name: string;
  download_url: string | null;
  payments: { amount: string; paid_on: string; method: string }[];
}

type Status = "overdue" | "partial" | "unpaid" | "paid";

const STATUS_LABEL: Record<Status, string> = {
  overdue: "Overdue",
  partial: "Part paid",
  unpaid: "Not paid",
  paid: "Paid",
};

const METHOD_LABEL: Record<string, string> = {
  bank: "Bank transfer",
  upi: "UPI",
  cheque: "Cheque",
  cash: "Cash",
  other: "Other",
};

/** Today as YYYY-MM-DD in the reader's own time zone (toISOString would use UTC). */
function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function statusOf(b: ClientBill): Status {
  if (b.payment_status === "paid") return "paid";
  if (b.due_date && b.due_date < today()) return "overdue";
  return b.payment_status === "partial" ? "partial" : "unpaid";
}

function money(value: number | string, currency: string): string {
  const n = Number(value);
  try {
    return new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 2 }).format(n);
  } catch {
    return `${currency} ${n.toFixed(2)}`;
  }
}

function date(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** Totals, kept apart per currency. */
function totals(bills: ClientBill[]) {
  const map = new Map<string, { billed: number; paid: number; due: number; overdue: number }>();
  for (const b of bills) {
    const t = map.get(b.currency) ?? { billed: 0, paid: 0, due: 0, overdue: 0 };
    t.billed += Number(b.amount);
    t.paid += Number(b.paid_amount);
    // a rounding difference of a paisa still counts as paid
    if (b.payment_status !== "paid") t.due += Number(b.balance);
    if (statusOf(b) === "overdue") t.overdue += Number(b.balance);
    map.set(b.currency, t);
  }
  return [...map.entries()];
}

function BillCard({ bill }: { bill: ClientBill }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const status = statusOf(bill);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch {
      setError("The PDF could not be opened. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const view = () => {
    // open the tab during the click, or the browser blocks it as a pop-up
    const tab = window.open("", "_blank");
    void run(async () => {
      try {
        const url = await billPdfUrl(bill.id);
        if (tab) tab.location.href = url;
        else window.location.href = url;
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } catch (e) {
        tab?.close();
        throw e;
      }
    });
  };

  return (
    <li className="cb-card">
      <div className="cb-main">
        <div className="cb-what">
          <h2>{bill.stage_name || `Bill ${bill.bill_number}`}</h2>
          <p>
            Bill {bill.bill_number} · {bill.project_name}
          </p>
          <p>
            Dated {date(bill.bill_date)}
            {bill.due_date && status !== "paid" && ` · Pay by ${date(bill.due_date)}`}
          </p>
        </div>
        <div className="cb-amount">
          <strong>{money(bill.amount, bill.currency)}</strong>
          <span className={`cb-status cb-${status}`}>{STATUS_LABEL[status]}</span>
        </div>
      </div>

      {Number(bill.paid_amount) > 0 && status !== "paid" && (
        <p className="cb-balance">
          Paid {money(bill.paid_amount, bill.currency)} · <strong>{money(bill.balance, bill.currency)} left to pay</strong>
        </p>
      )}

      {bill.payments.length > 0 && (
        <details className="cb-payments">
          <summary>
            {bill.payments.length === 1 ? "1 payment received" : `${bill.payments.length} payments received`}
          </summary>
          <ul>
            {bill.payments.map((p, i) => (
              <li key={i}>
                <span>{date(p.paid_on)}</span>
                <span>{METHOD_LABEL[p.method] ?? p.method}</span>
                <span>{money(p.amount, bill.currency)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {bill.download_url && (
        <div className="cb-actions">
          <button type="button" disabled={busy} onClick={view} aria-label={`View bill ${bill.bill_number}`}>
            View bill
          </button>
          <button
            type="button"
            disabled={busy}
            aria-label={`Download bill ${bill.bill_number} as PDF`}
            onClick={() => run(() => downloadBill(bill.id, bill.bill_number.replace(/[^\w-]+/g, "_")))}
          >
            Download PDF
          </button>
        </div>
      )}
      {error && (
        <p className="cb-error" role="alert">
          {error}
        </p>
      )}
    </li>
  );
}

export default function ClientBillsPage() {
  const router = useRouter();
  const [bills, setBills] = useState<ClientBill[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [project, setProject] = useState("");
  const [onlyOpen, setOnlyOpen] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    call<ClientBill[]>("/api/feecalc/my-bills/")
      .then(setBills)
      .catch(() => setFailed(true));
  }, []);

  useEffect(() => {
    if (!localStorage.getItem("access")) {
      router.replace("/auth/login?next=/main/client/bills");
      return;
    }
    load();
  }, [load, router]);

  const projects = [...new Map((bills ?? []).map((b) => [String(b.project), b.project_name])).entries()];
  const inProject = (bills ?? []).filter((b) => !project || String(b.project) === project);
  const shown = inProject.filter((b) => !onlyOpen || b.payment_status !== "paid");

  return (
    <main className="client-page cb-page">
      <Link href="/main/client" className="cb-back">
        ← Client Portal
      </Link>
      <h1>Bills</h1>

      {bills === null && !failed && (
        <p className="cb-note" role="status">
          Loading your bills…
        </p>
      )}
      {failed && (
        <p className="cb-error" role="alert">
          Your bills could not be loaded.{" "}
          <button type="button" onClick={load}>
            Try again
          </button>
        </p>
      )}
      {bills?.length === 0 && <p className="cb-note">No bills have been issued to you yet.</p>}

      {!!bills?.length && (
        <>
          {totals(inProject).map(([currency, t]) => (
            <dl key={currency} className="cb-totals">
              <div>
                <dt>Left to pay</dt>
                <dd>{money(t.due, currency)}</dd>
                {t.overdue > 0 && <dd className="cb-late">{money(t.overdue, currency)} overdue</dd>}
              </div>
              <div>
                <dt>Paid</dt>
                <dd>{money(t.paid, currency)}</dd>
              </div>
              <div>
                <dt>Total billed</dt>
                <dd>{money(t.billed, currency)}</dd>
              </div>
            </dl>
          ))}

          <div className="cb-filters">
            {projects.length > 1 && (
              <select aria-label="Project" value={project} onChange={(e) => setProject(e.target.value)}>
                <option value="">All projects</option>
                {projects.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            )}
            <label>
              <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} />
              Only bills left to pay
            </label>
          </div>

          {shown.length === 0 ? (
            <p className="cb-note">Nothing left to pay here.</p>
          ) : (
            <ul className="cb-list">
              {shown.map((b) => (
                <BillCard key={b.id} bill={b} />
              ))}
            </ul>
          )}
          <p className="cb-foot">
            Paid something that isn&apos;t shown here? It appears after your architect has recorded it.
          </p>
        </>
      )}
    </main>
  );
}
