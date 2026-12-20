import { Link } from "react-router";

const TABS = {
  overview: "Overview",
  data: "Data",
  dictionary: "Dictionary",
  files: "Files",
  versions: "Versions",
  access: "Access and licence",
} as const;
export type Tab = keyof typeof TABS;

/** The tab named in ?tab=, or the overview. */
export function tabOf(search: URLSearchParams): Tab {
  const asked = search.get("tab") ?? "";
  return Object.hasOwn(TABS, asked) ? (asked as Tab) : "overview";
}

/** Tabs are links, so each is its own address and works without JavaScript. */
export function Tabs({ current }: { current: Tab }) {
  return (
    <nav className="tabs" aria-label="Dataset sections">
      <ul>
        {(Object.entries(TABS) as [Tab, string][]).map(([tab, label]) => (
          <li key={tab}>
            <Link to={tab === "overview" ? "?" : `?tab=${tab}`} aria-current={tab === current ? "page" : undefined} preventScrollReset>
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
