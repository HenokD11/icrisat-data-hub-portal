import { Form } from "react-router";
import { useSearchBox } from "./search-box";

/** The home page search: one tall box joined to its button; the other filters ride along hidden. */
export function SearchForm({ query }: { query: URLSearchParams }) {
  const live = useSearchBox("q");
  const kept = [...query].filter(([key]) => key !== "q" && key !== "page");
  return (
    <Form method="get" role="search" className="search-form">
      <label htmlFor="q" className="visually-hidden">
        Search datasets
      </label>
      <div className="search-row">
        <input
          id="q"
          type="search"
          name="q"
          defaultValue={query.get("q") ?? ""}
          maxLength={200}
          placeholder="Search for any data…"
          aria-keyshortcuts="/"
          onChange={live}
        />
        {kept.map(([key, value]) => (
          <input key={key} type="hidden" name={key} value={value} />
        ))}
        {/* Icon only, as on ICRISAT Dataverse; the name stays "Search" for screen readers. */}
        <button type="submit" className="primary" aria-label="Search">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" aria-hidden="true" focusable="false">
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="m15.5 15.5 5 5" />
          </svg>
        </button>
      </div>
    </Form>
  );
}
