import type { ReactNode } from "react";
import { Link, useLocation, useRouteLoaderData, useSearchParams } from "react-router";
import type { LinkOut } from "../lib/api-types";
import type { Signpost } from "../lib/signposts";
import type { loader as rootLoader } from "../root";
import type { Change, Shelf } from "../server/api/dataset.server";
import { About } from "./about";
import { AccessTab } from "./access-tab";
import { DataTab } from "./data-tab";
import { DictionaryTab } from "./dictionary-tab";
import { FilesTab } from "./files-tab";
import { DatasetHeader } from "./header";
import { Overview } from "./overview";
import { type Tab, Tabs, tabOf } from "./tabs";
import { VersionsTab } from "./versions-tab";
import type { Dataset } from "./words";

/** What a page loaded: the record, and what its open tab needs. */
export type Shown = { dataset: Dataset; signs: Signpost[]; shelf: Shelf | null; changes: Change[]; addresses: LinkOut[] };

export function useSignedIn(): boolean {
  return !!useRouteLoaderData<typeof rootLoader>("root")?.user;
}

function Panel({ tab, shown }: { tab: Tab; shown: Shown }) {
  const { dataset, signs, shelf, changes, addresses } = shown;
  const panels: Record<Tab, () => ReactNode> = {
    overview: () => <Overview dataset={dataset} />,
    data: () => (shelf ? <DataTab dataset={dataset} shelf={shelf} /> : null),
    dictionary: () => (shelf ? <DictionaryTab shelf={shelf} /> : null),
    files: () => <FilesTab dataset={dataset} addresses={addresses} />,
    versions: () => <VersionsTab dataset={dataset} changes={changes} />,
    access: () => <AccessTab dataset={dataset} signs={signs} />,
  };
  return <div className="tab-panel">{panels[tab]()}</div>;
}

/** Where the reader is: Home › Datasets › this dataset. */
export function Breadcrumbs({ dataset }: { dataset: Dataset }) {
  return (
    <nav aria-label="Breadcrumb" className="breadcrumbs">
      <ol>
        <li>
          <Link to="/">Home</Link>
        </li>
        <li>
          <Link to="/?page=1">Datasets</Link>
        </li>
        <li aria-current="page">{dataset.metadata.title ?? "Untitled dataset"}</li>
      </ol>
    </nav>
  );
}

/** The dataset page body, shared by the main page and each version's page. */
export function Record({ shown, top }: { shown: Shown; top: ReactNode }) {
  const [search] = useSearchParams();
  const tab = tabOf(search);
  return (
    <>
      <Breadcrumbs dataset={shown.dataset} />
      {/* The shared header stays as it is; the side panel and tabs are laid out around it. */}
      <article className="record">
        <DatasetHeader dataset={shown.dataset} />
        {/* One column on wide screens; on phones the facts move below the tabs (styles.css). */}
        <div className="record-side">
          {top}
          <About dataset={shown.dataset} />
        </div>
        <div className="record-body">
          <Tabs current={tab} />
          <Panel tab={tab} shown={shown} />
        </div>
      </article>
    </>
  );
}

/** Signed out, a dataset shared with signed-in people looks missing: say how to find out (principle 5). */
export function NotFoundHere({ what }: { what: string }) {
  const signedIn = useSignedIn();
  const { pathname } = useLocation();
  return (
    <>
      <h1>{what} not found</h1>
      {signedIn ? (
        <p>Check the address. It may have been removed, or not shared with you.</p>
      ) : (
        <p>
          Check the address. Some datasets are shared only with people who have an account:{" "}
          <Link to={`/sign-in?next=${encodeURIComponent(pathname)}`}>sign in</Link> to see them.
        </p>
      )}
      <p>
        <Link to="/">Go to the home page</Link>
      </p>
    </>
  );
}
