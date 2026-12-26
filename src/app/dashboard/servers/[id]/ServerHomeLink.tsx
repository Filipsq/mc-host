"use client";

import Link from "next/link";
import { useParams, usePathname } from "next/navigation";

/** The way back to the server's overview; left out when that's the page that couldn't be opened. */
export default function ServerHomeLink({ label }: { label: string }) {
  const { id } = useParams<{ id: string }>();
  const home = `/dashboard/servers/${id}`;
  if (usePathname() === home) return null;
  return <Link className="button" href={home}>{label}</Link>;
}
