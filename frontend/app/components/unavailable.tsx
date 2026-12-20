import { Link, useLocation } from "react-router";

/** Shown by the root error boundary when the API is down (503): what happened, and the one thing to do. */
export function Unavailable() {
  const { pathname, search } = useLocation();
  return (
    <>
      <h1>The hub isn&apos;t available right now</h1>
      <p>This is on our side, not yours. Try again in a minute.</p>
      <p>
        <Link to={pathname + search} reloadDocument>
          Try again
        </Link>
      </p>
    </>
  );
}
