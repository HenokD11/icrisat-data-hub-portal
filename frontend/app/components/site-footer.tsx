import { Link, NavLink } from "react-router";
import logo from "../assets/icrisat-logo.png";

/** Marks the one link that leaves the hub; the words beside it say so to screen readers. */
function ExternalIcon() {
  return (
    <svg className="external-icon" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false">
      <path d="M9 2h5v5M14 2 7 9M12 9.5V14H2V4h4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The site footer: a quiet tinted band. The logo and the hub's name, its pages, then the copyright line.
 * NavLink marks the page you are on (aria-current), so its own link does not look like somewhere to go. */
export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-footer-main">
        <div className="site-footer-name">
          {/* The same logo as the header, unaltered and in proportion (ICRISAT's usage rules). */}
          <Link to="/" className="site-footer-brand">
            <img src={logo} alt="ICRISAT" width={99} height={40} />
            <strong>
              Data <span className="site-name-hub">Hub</span>
            </strong>
          </Link>
          <span>Research data from ICRISAT and its partners.</span>
        </div>
        <nav aria-label="Footer">
          <ul>
            <li>
              <a href="/docs">API documentation</a>
            </li>
            <li>
              <NavLink to="/ai-tools">For AI tools</NavLink>
            </li>
          </ul>
        </nav>
      </div>
      <p className="site-footer-legal">
        {/* UTC on server and browser alike; they can only disagree in the minutes around New Year. */}
        Copyright © {new Date().getUTCFullYear()}{" "}
        <a href="https://www.icrisat.org">
          ICRISAT
          <span className="visually-hidden"> (icrisat.org, another site)</span>
          <ExternalIcon />
        </a>
      </p>
    </footer>
  );
}
