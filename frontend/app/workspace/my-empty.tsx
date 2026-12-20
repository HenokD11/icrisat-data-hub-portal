import { Link } from "react-router";

const PATH = [
  ["Describe it", "Add your files or links, a title and a description, and choose who can see it."],
  ["A curator reviews it", "Their decision shows here, in My datasets."],
  ["It's published", "Or it comes back to you with a reason to fix."],
];

/** A new owner's first look: the count line, the road from draft to published, then the one thing to do. */
export function MyEmpty() {
  return (
    <div className="my-empty">
      <p className="no-results">
        <strong>0</strong> datasets. You haven&apos;t started a dataset yet.
      </p>
      <section className="my-path-panel" aria-labelledby="my-path-title">
        <h2 id="my-path-title">How sharing a dataset works</h2>
        <ol className="my-path">
          {PATH.map(([name, detail], index) => (
            <li key={name}>
              <span className="step-number" aria-hidden="true">
                {index + 1}
              </span>
              <strong>{name}</strong>
              <span>{detail}</span>
            </li>
          ))}
        </ol>
        <p className="my-path-start">
          <Link to="/workspace/new" className="primary">
            <span className="start-plus" aria-hidden="true" /> Start a dataset
          </Link>
          <span>It stays a private draft until you send it for review.</span>
        </p>
      </section>
    </div>
  );
}
