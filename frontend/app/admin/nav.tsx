import { NavLink } from "react-router";

/** The admin area's three pages; NavLink marks the current one with aria-current. */
export function AdminNav() {
  return (
    <nav aria-label="Admin" className="tabs">
      <ul className="plain">
        <li><NavLink to="/admin" end>People</NavLink></li>
        <li><NavLink to="/admin/organisations">Organisations</NavLink></li>
        <li><NavLink to="/admin/categories">Categories</NavLink></li>
      </ul>
    </nav>
  );
}
