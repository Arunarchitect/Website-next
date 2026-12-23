import type { Metadata } from "next";
import ReportReader from "../../[id]/ReportReader";

// The address is the key to the report: keep it out of search engines and referrers.
export const metadata: Metadata = {
  title: "Shared report",
  description: "A report shared with you.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function SharedReportPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <ReportReader path={`/public/${token}`} guest />;
}
