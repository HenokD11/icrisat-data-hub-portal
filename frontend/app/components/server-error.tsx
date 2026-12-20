import { Link } from "react-router";

/** Shown by the root error boundary for anything but a 404; never shows the error itself. */
export function ServerError() {
  return (
    <>
      <h1>Something went wrong</h1>
      <p>
        Try again in a minute, or <Link to="/">go to the home page</Link>.
      </p>
    </>
  );
}
