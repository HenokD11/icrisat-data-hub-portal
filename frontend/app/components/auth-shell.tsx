import type { ReactNode } from "react";
import { FieldArt } from "./field-art";

const POINTS = [
  "Open datasets download without an account.",
  "A curator checks every dataset before it's published.",
  "Each dataset keeps its own access level.",
];

/** Sign-in and activation: the form on white, joined to a green panel with the home band's field.
 * On a phone the panel steps aside, so the form is all there is. */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="auth-layout">
      <div className="auth-panel">{children}</div>
      <aside className="auth-aside" aria-label="About the hub">
        <p className="auth-aside-title">Research data from the drylands of Africa and Asia</p>
        <ul className="plain">
          {POINTS.map((point) => (
            <li key={point}>
              <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
                <path d="m4.5 10.5 3.5 3.5 7.5-8" />
              </svg>
              {point}
            </li>
          ))}
        </ul>
        <FieldArt />
      </aside>
    </div>
  );
}
