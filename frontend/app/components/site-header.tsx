import logo from "../assets/icrisat-logo.png";
import { useState } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { useMenusClose } from "./menus";
import { apiPost, rememberCsrf } from "../lib/browser-api";
import { useHydrated } from "./form";
import { ApiError, message } from "../lib/errors";
import { type Reviews, reviewsAny } from "../lib/reviews";

type User = { name: string; email: string; role: "admin" | "curator" | "contributor" | "disabled"; reviews: Reviews; admin: boolean };

function SignOut() {
  const [problem, setProblem] = useState<string | null>(null);
  const hydrated = useHydrated(); // signing out posts from the browser, so it needs JavaScript
  async function signOut() {
    try {
      await apiPost("/auth/logout");
    } catch (error) {
      // 401: the session had already ended, which is what signing out wants.
      if (!(error instanceof ApiError && error.status === 401)) {
        setProblem(error instanceof ApiError ? message(error) : message(new ApiError(0, "", null)));
        return;
      }
    }
    rememberCsrf(null);
    window.location.assign("/"); // a full load, so nothing of the session stays in memory
  }
  return (
    <>
      <button type="button" className="sign-out" disabled={!hydrated} onClick={() => void signOut()}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
          <path d="M9 4H5v16h4M16 8l4 4-4 4M20 12H10" />
        </svg>
        Sign out
      </button>
      {problem ? (
        <span className="field-error" role="alert">
          {problem}
        </span>
      ) : null}
    </>
  );
}

const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The first visible character of a name (a whole grapheme, so Ethiopic and accented names stay intact). */
function initial(name: string): string {
  const first = GRAPHEMES.segment(name.trim())[Symbol.iterator]().next();
  return first.done ? "?" : first.value.segment.toUpperCase();
}

/** The signed-in person as a circle with their initial; the full "Signed in as …" is its name for screen readers and on hover. */
function Avatar({ name }: { name: string }) {
  const label = `Signed in as ${name}`;
  return (
    <span className="avatar" role="img" aria-label={label} title={label}>
      {initial(name)}
    </span>
  );
}

const ROLE: Record<User["role"], string> = { admin: "Admin", curator: "Curator", contributor: "Contributor", disabled: "Disabled" };

/** The circle opens a small menu: who is signed in, their role, and Sign out. A native disclosure: it opens by click,
 * keyboard or touch without JavaScript (signing out itself still needs it, as before). */
function AccountMenu({ user }: { user: User }) {
  return (
    <details className="account-menu">
      <summary>
        <Avatar name={user.name} />
        <span className="chevron" aria-hidden="true" />
      </summary>
      <div className="account-menu-panel">
        <div className="account-who">
          <span className="avatar quiet" aria-hidden="true">
            {initial(user.name)}
          </span>
          <p>
            <strong>{user.name}</strong>
            <span>{user.email}</span>
          </p>
        </div>
        <p className="account-role">Role: {ROLE[user.role]}</p>
        {/* Phones only (styles.css): the header's links, hidden there, so the header stays one row. */}
        <ul className="account-menu-links">
          <NavLinks user={user} inMenu />
        </ul>
        {/* A tool few people need, so it lives here rather than in the header. */}
        <ul className="account-menu-links always">
          <li>
            <NavLink to="/account/tokens" className="menu-item icon-key">
              API tokens
            </NavLink>
          </li>
        </ul>
        <SignOut />
      </div>
    </details>
  );
}

/** Start a dataset: the header's one button; in the account menu, an item like the others. */
function StartLink({ inMenu }: { inMenu: boolean }) {
  return (
    <li>
      <NavLink to="/workspace/new" end className={inMenu ? "menu-item icon-plus" : "nav-cta"}>
        Start a dataset
      </NavLink>
    </li>
  );
}

/** The signed-in pages. Wide screens show them in the header; phones show them in the account menu instead.
 * NavLink marks the page you are on (aria-current). My datasets has its own "Start a dataset" button, so the header's goes. */
function NavLinks({ user, inMenu = false }: { user: User; inMenu?: boolean }) {
  const { pathname } = useLocation();
  // Each link carries its icon: a menu item in the account menu, an icon-and-word link in the header, where
  // "Start a dataset" (StartLink) is the one green button.
  const look = (icon: string) => `${inMenu ? "menu-item" : "nav-link"} ${icon}`;
  return (
    <>
      <li><NavLink to="/workspace" end className={look("icon-list")}>My datasets</NavLink></li>
      {reviewsAny(user.reviews) ? <li><NavLink to="/review" className={look("icon-review")}>Review</NavLink></li> : null}
      {user.admin ? <li><NavLink to="/admin" className={look("icon-admin")}>Admin</NavLink></li> : null}
      {pathname === "/workspace" ? null : <StartLink inMenu={inMenu} />}
    </>
  );
}

function MainNav({ user, pathname, search }: { user: User | null; pathname: string; search: string }) {
  if (user) {
    return (
      <ul className="account">
        <NavLinks user={user} />
        <li>
          <AccountMenu user={user} />
        </li>
      </ul>
    );
  }
  const next = `?next=${encodeURIComponent(pathname + search)}`;
  return (
    <ul className="account">
      <li className="nav-wide">
        <NavLink to="/ai-tools">For AI tools</NavLink>
      </li>
      <li>
        <Link to={`/sign-in${next}`} className="sign-in">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" focusable="false">
            <circle cx="12" cy="8" r="4" />
            <path d="M4.5 20.5c1.2-3.8 4-5.5 7.5-5.5s6.3 1.7 7.5 5.5" />
          </svg>
          Sign in
        </Link>
      </li>
    </ul>
  );
}

const QUIET = ["/sign-in", "/activate"];

export function SiteHeader({ user }: { user: User | null }) {
  const { pathname, search } = useLocation();
  useMenusClose(pathname + search);
  return (
    <header className="site-header">
      {/* ICRISAT's logo, unaltered and in proportion (its usage rules); used on Henok's approval, pending communications' confirmation. */}
      <Link to="/" className="site-name">
        <img src={logo} alt="ICRISAT" width={139} height={56} />
        <span>
          Data <span className="site-name-hub">Hub</span>
        </span>
      </Link>
      {/* Signing in or activating, a Sign in link would lead away from the form. */}
      {user || !QUIET.includes(pathname) ? (
        <nav aria-label="Main">
          <MainNav user={user} pathname={pathname} search={search} />
        </nav>
      ) : null}
    </header>
  );
}
