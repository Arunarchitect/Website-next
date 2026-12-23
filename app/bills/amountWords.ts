// app/bills/amountWords.ts — Indian-style amount in words, same as the bill PDF's {{amount_in_words}}
// 1234567.5 → "Rupees Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven and Fifty Paise Only"
const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven",
  "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

const two = (n: number) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? " " + ONES[n % 10] : ""));
const three = (n: number) => {
  const h = Math.floor(n / 100), r = n % 100;
  return [h ? `${ONES[h]} Hundred` : "", r ? two(r) : ""].filter(Boolean).join(" ");
};
function indian(n: number): string {
  if (n === 0) return "Zero";
  const parts: string[] = [];
  for (const [div, name] of [[1e7, "Crore"], [1e5, "Lakh"], [1e3, "Thousand"]] as [number, string][]) {
    const q = Math.floor(n / div);
    if (q) { parts.push(`${indian(q)} ${name}`); n -= q * div; }
  }
  if (n) parts.push(three(n));
  return parts.join(" ");
}

export function amountInWords(value: number, currency = "INR"): string {
  if (currency !== "INR" || !isFinite(value) || value < 0) return "";
  const paiseTotal = Math.round(value * 100);
  const rupees = Math.floor(paiseTotal / 100), paise = paiseTotal % 100;
  return `Rupees ${indian(rupees)}${paise ? ` and ${two(paise)} Paise` : ""} Only`;
}
