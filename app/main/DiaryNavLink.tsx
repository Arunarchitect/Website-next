// app/main/DiaryNavLink.tsx
//
// The Diary button in the dashboards' top menu. Shows only for people the
// diary is open to: its owner, or anyone let in personally, through an
// organisation or through a project (decided by the server, diary/access.py).
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

const API_BASE_URL = process.env.NEXT_PUBLIC_HOST || "http://localhost:8000";

export default function DiaryNavLink({ className }: { className: string }) {
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    const token = localStorage.getItem("access");
    if (!token) return;
    let cancelled = false;
    fetch(`${API_BASE_URL}/api/diary/me/`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled) setAllowed(data?.allowed === true);
      })
      .catch(() => {
        // Can't tell: leave the button out. The dashboard works without it.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!allowed) return null;

  return (
    <Link href="/diary" className={className}>
      <i className="ti ti-notebook" aria-hidden="true" />
      <span>Diary</span>
    </Link>
  );
}
