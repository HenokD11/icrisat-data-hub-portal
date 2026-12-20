import { Link } from "react-router";
import { LostArt } from "./empty-art";

/** The 404 page body, shared by the catch-all route and the root error boundary: "404" planted as seedlings, the lens still looking. */
export function NotFound() {
  return (
    <div className="lost">
      <LostArt />
      <div>
        <h1>Page not found</h1>
        <p className="lead">Nothing grows at this address. Check it for typing mistakes, or search the hub instead.</p>
        <p className="lost-actions">
          <Link to="/" className="primary">
            Search datasets
          </Link>
        </p>
      </div>
    </div>
  );
}
