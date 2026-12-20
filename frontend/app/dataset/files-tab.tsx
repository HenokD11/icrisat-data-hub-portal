import type { LinkOut } from "../lib/api-types";
import { safeHref } from "../lib/safe";
import { KINDS } from "../workspace/link-rules";
import { contentHref } from "./next-step";
import { type Dataset, linkStatus, size } from "./words";

function FileTable({ dataset }: { dataset: Dataset }) {
  return (
    <table>
      <caption>Files in version {dataset.version}</caption>
      <thead>
        <tr>
          <th scope="col">File</th>
          <th scope="col">Size</th>
        </tr>
      </thead>
      <tbody>
        {dataset.files.map((file) => (
          <tr key={file.name}>
            <th scope="row">{dataset.can_download ? <a href={contentHref(dataset, file.name)} download>{file.name}</a> : file.name}</th>
            <td>{size(file.size)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The address only when the API gave it (the reader may use the data); otherwise the name alone. */
function Where({ link }: { link?: LinkOut }) {
  if (!link) return null;
  const web = safeHref(link.url);
  return (
    <>
      <br />
      {web ? <a className="data" href={web} rel="noopener noreferrer">{link.url}</a> : <span className="data">{link.url}</span>}
      {link.secret_env ? <span className="hint"> Needs your own key, set as {link.secret_env}.</span> : null}
    </>
  );
}

function LinkTable({ links, addresses }: { links: Dataset["links"]; addresses: LinkOut[] }) {
  return (
    <table>
      <caption>Data held elsewhere</caption>
      <thead>
        <tr>
          <th scope="col">Name</th>
          <th scope="col">Kind</th>
          <th scope="col">Last check</th>
        </tr>
      </thead>
      <tbody>
        {links.map((link) => (
          <tr key={link.name}>
            <th scope="row">
              {link.name}
              <Where link={addresses.find((a) => a.name === link.name)} />
            </th>
            <td>{KINDS.find((k) => k.value === link.kind)?.label ?? link.kind}</td>
            <td>{linkStatus(link.status)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The files with their sizes, and data the dataset links to. */
export function FilesTab({ dataset, addresses }: { dataset: Dataset; addresses: LinkOut[] }) {
  return (
    <>
      <h2 className="visually-hidden">Files</h2>
      {dataset.files.length ? <FileTable dataset={dataset} /> : null}
      {dataset.links.length ? <LinkTable links={dataset.links} addresses={addresses} /> : null}
      {!dataset.files.length && !dataset.links.length ? (
        <p className="no-results">
          <strong>0</strong> files in this version.
        </p>
      ) : null}
    </>
  );
}
