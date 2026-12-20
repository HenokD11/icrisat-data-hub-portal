import type { ReactNode } from "react";

/** "⋯" and a small "Actions" panel: every row menu in the portal. Items are .menu-item links or buttons with an icon
 * class (styles.css). A native disclosure, so it opens without JavaScript; menus.ts closes it the way menus close. */
export function ActionMenu({ label, open, children }: { label: string; open?: boolean; children: ReactNode }) {
  return (
    <details className="action-menu" open={open || undefined}>
      <summary>
        <span aria-hidden="true">⋯</span>
        <span className="visually-hidden">{label}</span>
      </summary>
      <div className="action-menu-panel">
        <p className="action-menu-head" aria-hidden="true">
          Actions
        </p>
        {children}
      </div>
    </details>
  );
}
