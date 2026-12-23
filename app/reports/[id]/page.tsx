"use client";

import { useParams } from "next/navigation";
import ReportReader from "./ReportReader";

export default function ReportPage() {
  const { id } = useParams<{ id: string }>();
  return <ReportReader path={`/docs/${id}`} />;
}
