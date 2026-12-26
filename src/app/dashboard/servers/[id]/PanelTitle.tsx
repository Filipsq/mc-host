import type { ReactNode } from "react";
import { PAGE_ICONS, toneOf, type PageKey } from "./navIcons";

/** The title of one page of the panel, with the icon and colour its row has in the menu. */
export default function PanelTitle({ page, children }: { page: PageKey; children: ReactNode }) {
  const Icon = PAGE_ICONS[page];
  return (
    <h2 className="panel-title" data-tone={toneOf(page)}>
      <span className="tone-tile" aria-hidden>
        <Icon size={19} />
      </span>
      {children}
    </h2>
  );
}
