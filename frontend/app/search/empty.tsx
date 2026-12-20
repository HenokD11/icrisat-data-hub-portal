import { Link } from "react-router";
import { EmptyState } from "../components/empty-art";
import { useSignedIn } from "../dataset/record";

/** Nothing published at all: the same quiet count line as a full hub, then one calm sentence. */
export function EmptyHub() {
  const signedIn = useSignedIn();
  return (
    <>
      <div className="results-count">
        <h2>
          <strong>0</strong> datasets available
        </h2>
      </div>
      <EmptyState kind="sprout">
        <p className="no-results">No datasets have been published yet.</p>
        {signedIn ? (
          <p>
            <Link to="/workspace/new" className="primary">
              Start a dataset
            </Link>
          </p>
        ) : null}
      </EmptyState>
    </>
  );
}

/** Under the "0 datasets" line: an empty hub says so; a missed search says what to try. */
export function NoResults({ query, published }: { query: URLSearchParams; published: number }) {
  const filtered = [...query.keys()].some((key) => key !== "q" && key !== "page");
  return (
    <EmptyState kind="search">
      <p className="no-results">
        {published
          ? `Try fewer or different words, ${filtered ? "removing a filter, " : ""}or a crop or country name on its own.`
          : "No datasets have been published yet."}
      </p>
    </EmptyState>
  );
}
