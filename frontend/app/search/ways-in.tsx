import { Link } from "react-router";

/** Under the band on the bare home page, for signed-out visitors: the three things people come here to do.
 * Search results never show it, so the results stay first. Start a dataset goes through sign-in.
 * While nothing is published, the download card stays off: there is nothing to download. */
export function WaysIn({ published }: { published: number }) {
  return (
    <ul className="ways-in plain" aria-label="What you can do here">
      {published ? (
        <li>
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M12 3v14m-5-5 5 5 5-5M5 21h14" />
          </svg>
          <h2>Download open data</h2>
          <p>Open datasets download without an account. Restricted ones say who to ask.</p>
        </li>
      ) : null}
      <li>
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M12 21V8m-5 5 5-5 5 5M5 3h14" />
        </svg>
        <h2>Share your data</h2>
        <p>
          A curator checks each dataset before it&apos;s published. Starting one needs an invited account.{" "}
          <Link to="/workspace/new">Start a dataset</Link>
        </p>
      </li>
      <li>
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M8 6 3 12l5 6m8-12 5 6-5 6M14 4l-4 16" />
        </svg>
        <h2>Connect an AI tool</h2>
        <p>
          Assistants and agents can search and read datasets too. <Link to="/ai-tools">Set one up</Link>
        </p>
      </li>
    </ul>
  );
}
