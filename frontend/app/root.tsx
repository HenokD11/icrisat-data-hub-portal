import type { ReactNode } from "react";
import {
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  isRouteErrorResponse,
  useRouteLoaderData,
} from "react-router";
import type { Route } from "./+types/root";
import { NotFound } from "./components/not-found";
import { NavProgress, PageSkeleton, usePageLoading } from "./components/page-loading";
import { ServerError } from "./components/server-error";
import { SiteFooter } from "./components/site-footer";
import { SiteHeader } from "./components/site-header";
import { Unavailable } from "./components/unavailable";
import { reviewsOf } from "./lib/reviews";
import { currentUser } from "./server/api/auth.server";
import "@fontsource-variable/public-sans";
import "@fontsource-variable/jetbrains-mono"; // code and identifiers // self-hosted, so the CSP (fonts from this origin) allows it
import "./styles.css";
import bodyFont from "@fontsource-variable/public-sans/files/public-sans-latin-wght-normal.woff2?url";

// The body font comes with the page, so a first visit doesn't redraw every line when it arrives.
export const links: Route.LinksFunction = () => [{ rel: "preload", href: bodyFont, as: "font", type: "font/woff2", crossOrigin: "anonymous" }];

export async function loader({ request }: Route.LoaderArgs) {
  const me = await currentUser(request);
  // Only what the page shows: the CSRF token never goes into server-rendered HTML.
  return { user: me && { id: me.id, name: me.name, email: me.email, role: me.access.role, reviews: reviewsOf(me.access), admin: me.access.role === "admin" } };
}

export function Layout({ children }: { children: ReactNode }) {
  const user = useRouteLoaderData<typeof loader>("root")?.user;
  const loading = usePageLoading();
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="icon" href="/favicon.ico" />
        <Meta />
        <Links />
      </head>
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <SiteHeader user={user ?? null} />
        <NavProgress />
        <main id="main" tabIndex={-1} aria-busy={loading}>
          {loading ? <PageSkeleton /> : null}
          {children}
        </main>
        <SiteFooter />
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}

const ERROR_PAGES = {
  404: { title: "Page not found", Body: NotFound },
  503: { title: "Not available right now", Body: Unavailable },
} as const;

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const status = isRouteErrorResponse(error) ? error.status : 500;
  const { title, Body } = status === 404 || status === 503 ? ERROR_PAGES[status] : { title: "Something went wrong", Body: ServerError };
  // Route meta does not run for an error page, so it names itself (WCAG 2.4.2).
  return (
    <>
      <title>{`${title} · ICRISAT Data Hub`}</title>
      <Body />
    </>
  );
}
