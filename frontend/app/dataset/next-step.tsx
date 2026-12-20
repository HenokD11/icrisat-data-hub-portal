import { Link, useLocation } from "react-router";
import { RequestAccess } from "./request-access";
import { type Dataset, day, filePath, size } from "./words";

const formatOf = (name: string) => (name.includes(".") ? (name.split(".").pop() ?? "").toUpperCase() : "File");

/** A file's download address; the browser fetches it from the API with its own session. */
export function contentHref(dataset: Dataset, name: string): string {
  return `/api/v1${filePath(dataset, name, "/content")}`;
}

function Downloads({ dataset }: { dataset: Dataset }) {
  return (
    <>
      <h2>Get the data</h2>
      <ul className="downloads">
        {dataset.files.map((file) => (
          <li key={file.name}>
            <a className={dataset.files.length > 1 ? "secondary download" : "primary download"} href={contentHref(dataset, file.name)} download>
              <span>
                Download <span className="file-name">{file.name}</span>
              </span>
            </a>
            <span className="muted">
              {formatOf(file.name)} · {size(file.size)}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

function Embargoed({ dataset }: { dataset: Dataset }) {
  return (
    <>
      <h2>{dataset.embargo_until ? `Files available on ${day(dataset.embargo_until)}` : "Files not available yet"}</h2>
      <p>{dataset.embargo_reason}</p>
    </>
  );
}

function SignIn() {
  const { pathname } = useLocation();
  return (
    <>
      <h2>The data needs an account</h2>
      <p>
        <Link to={`/sign-in?next=${encodeURIComponent(pathname)}`}>Sign in</Link> to download it or ask for access.
      </p>
    </>
  );
}

type Props = { dataset: Dataset; signedIn: boolean };

function Step({ dataset, signedIn }: Props) {
  if (dataset.can_download) return <Downloads dataset={dataset} />;
  if (dataset.embargo_reason) return <Embargoed dataset={dataset} />;
  if (!signedIn) return <SignIn />;
  return <RequestAccess dataset={dataset} />;
}

/** The one thing to do next with the data: download it, wait for the embargo, sign in, or ask. Never a dead end. */
export function NextStep(props: Props) {
  if (!props.dataset.files.length) return null; // links only: the Files tab lists them
  return (
    <section className="next-step" id="get-data" aria-label="The data">
      <Step {...props} />
    </section>
  );
}
