"use client";

import { usePathname } from "next/navigation";

/** The panel's outer box. It marks every page but the overview, where phones fold the header to leave room for the page. */
export default function PanelFrame({ id, className, children }: { id: string; className: string; children: React.ReactNode }) {
  const overview = usePathname() === `/dashboard/servers/${id}`;
  return <main className={overview ? className : `${className} inner-page`}>{children}</main>;
}
