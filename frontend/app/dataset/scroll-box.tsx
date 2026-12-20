import type { ReactNode } from "react";

// A wide table scrolls inside its own box; keyboard users need to focus the box to scroll it
// (WCAG 2.1.1), so it is a labelled region in the tab order.
const FOCUSABLE = 0;

export function ScrollBox({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="scroll" role="region" aria-label={label} tabIndex={FOCUSABLE}>
      {children}
    </div>
  );
}
