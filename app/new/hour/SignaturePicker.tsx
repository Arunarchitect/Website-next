"use client";
/**
 * Choose one of MY saved signatures (from /bills/sign), and optionally a seal,
 * to sign a monthly report as the approver. Starts blank: signing is always a
 * deliberate choice.
 */
import { useEffect, useState, type CSSProperties } from "react";
import { fetchMySignatures, type SignatureAsset } from "@/app/bills/billsApi";

export interface SignChoice {
  signature: SignatureAsset;
  seal: SignatureAsset | null;
  /** printed under the signature */
  signedBy: string;
}

export interface PdfImage {
  data: string;
  /** width / height */
  ratio: number;
}
export interface PdfSignature {
  signature: PdfImage;
  seal: PdfImage | null;
  signedBy: string;
}

/** jsPDF can't draw SVG, so every signature becomes a sharp PNG first. */
async function toPdfImage(asset: SignatureAsset): Promise<PdfImage> {
  let src = asset.data_uri;
  if (asset.kind === "svg") {
    // an SVG with only a viewBox has no size of its own in some browsers
    const doc = new DOMParser().parseFromString(await (await fetch(src)).text(), "image/svg+xml");
    const svg = doc.documentElement;
    const box = (svg.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
    if (box.length === 4 && box[2] > 0 && box[3] > 0) {
      svg.setAttribute("width", String(box[2]));
      svg.setAttribute("height", String(box[3]));
    }
    src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(svg));
  }
  const img = new Image();
  img.src = src;
  await img.decode();
  const ratio = img.naturalWidth / img.naturalHeight;
  if (!(ratio > 0)) throw new Error(`"${asset.name}" can't be drawn.`);
  const canvas = document.createElement("canvas");
  canvas.width = ratio >= 1 ? 900 : Math.round(900 * ratio);
  canvas.height = ratio >= 1 ? Math.round(900 / ratio) : 900;
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return { data: canvas.toDataURL("image/png"), ratio };
}

export async function toPdfSignature(choice: SignChoice): Promise<PdfSignature> {
  return {
    signature: await toPdfImage(choice.signature),
    seal: choice.seal ? await toPdfImage(choice.seal) : null,
    signedBy: choice.signedBy,
  };
}

const label: CSSProperties = { fontSize: 11, color: "#94a3b8" };
const field: CSSProperties = {
  display: "block", width: "100%", boxSizing: "border-box", marginTop: 4, padding: "7px 10px",
  background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 7,
  fontSize: 12, color: "#f1f5f9", fontFamily: "'DM Sans',sans-serif",
};

/** Give it a new `key` to start blank again (another person or month). */
export default function SignaturePicker({ myName, onChange }: {
  /** my name, printed under my signature unless I type another */
  myName?: string;
  onChange: (choice: SignChoice | null) => void;
}) {
  const [assets, setAssets] = useState<SignatureAsset[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [pick, setPick] = useState({ sign: 0, seal: 0, name: "" });

  useEffect(() => {
    fetchMySignatures().then(setAssets).catch(() => setFailed(true));
  }, []);

  if (failed) return <div style={{ ...label, color: "#ef4444" }}>Your signatures couldn&apos;t be loaded. Refresh the page.</div>;
  if (!assets) return null;
  const signatures = assets.filter((a) => a.role === "signature");
  const seals = assets.filter((a) => a.role === "seal");
  const signature = signatures.find((a) => a.id === pick.sign);
  const seal = seals.find((a) => a.id === pick.seal);
  const defaultName = myName || signature?.name || "";

  function change(next: typeof pick) {
    setPick(next);
    const s = signatures.find((a) => a.id === next.sign);
    onChange(s ? {
      signature: s,
      seal: seals.find((a) => a.id === next.seal) ?? null,
      signedBy: next.name.trim() || myName || s.name,
    } : null);
  }

  if (!signatures.length)
    return (
      <div style={label}>
        To sign, first <a href="/bills/sign" style={{ color: "#818cf8" }}>add your signature</a>.
      </div>
    );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <label style={label}>
        Approved by
        <select value={pick.sign} onChange={(e) => change({ ...pick, sign: Number(e.target.value) })} style={field}>
          <option value={0}>Leave blank</option>
          {signatures.map((a) => <option key={a.id} value={a.id}>Sign with: {a.name}</option>)}
        </select>
      </label>
      {signature && seals.length > 0 && (
        <label style={label}>
          Seal
          <select value={pick.seal} onChange={(e) => change({ ...pick, seal: Number(e.target.value) })} style={field}>
            <option value={0}>No seal</option>
            {seals.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
      )}
      {signature && (
        <>
          <div style={{ display: "flex", gap: 8, background: "#fff", borderRadius: 7, padding: 6 }}>
            {[signature, ...(seal ? [seal] : [])].map((a) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={a.id} src={a.data_uri} alt={a.name} style={{ height: 48, maxWidth: 140, objectFit: "contain" }} />
            ))}
          </div>
          <label style={label}>
            Name under the signature
            <input value={pick.name} onChange={(e) => change({ ...pick, name: e.target.value })}
              placeholder={defaultName} maxLength={60} style={field} />
          </label>
        </>
      )}
    </div>
  );
}
