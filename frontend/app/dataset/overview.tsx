import type { ReactNode } from "react";
import { safeHref } from "../lib/safe";
import { type Dataset, day } from "./words";

type Meta = Dataset["metadata"];

/** A titled block, left out when it has nothing to say (docs/PORTAL.md principle 8). */
function Part({ title, children }: { title: string; children: ReactNode }) {
  return children ? (
    <section className="part">
      <h3>{title}</h3>
      {children}
    </section>
  ) : null;
}

function Paragraphs({ text }: { text?: string | null }) {
  if (!text) return null;
  return text.split(/\n\s*\n/).map((para, index) => <p key={index}>{para}</p>);
}

function Authors({ authors }: { authors: Meta["authors"] }) {
  if (!authors.length) return null;
  return (
    <ul className="plain">
      {authors.map((person, index) => (
        <li key={index}>
          {person.name}
          {person.orcid ? (
            <>
              {" · "}
              <a href={`https://orcid.org/${encodeURIComponent(person.orcid)}`}>ORCID</a>
            </>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function placeOf(place: Meta["place"]): string | null {
  if (!place) return null;
  if (place.kind === "area") return place.name;
  return `Map area: longitude ${String(place.west)} to ${String(place.east)}, latitude ${String(place.south)} to ${String(place.north)}`;
}

/** Dates and place only: the countries are already in "About this dataset". */
function coverage(meta: Meta): string[] {
  const dates = [meta.start_date, meta.end_date].filter((d): d is string => !!d).map(day).join(" to ");
  return [dates, placeOf(meta.place) ?? ""].filter(Boolean);
}

/** Each AGROVOC subject by the name it was picked by, linked to its concept. */
function Subjects({ subjects }: { subjects: Meta["subjects"] }) {
  return (
    <ul className="plain">
      {subjects.map((subject) => (
        <li key={subject.uri}>
          {safeHref(subject.uri) ? <a href={subject.uri}>{subject.label}</a> : subject.label}
        </li>
      ))}
    </ul>
  );
}

function Lines({ lines }: { lines: string[] }) {
  return lines.length ? (
    <ul className="plain">
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  ) : null;
}

/** What the data is, who made it, and what to know before reusing it. */
export function Overview({ dataset }: { dataset: Dataset }) {
  const meta = dataset.metadata;
  return (
    <>
      <h2 className="visually-hidden">Overview</h2>
      <div className="prose">
        <Paragraphs text={meta.description} />
      </div>
      <Part title="Authors">{meta.authors.length ? <Authors authors={meta.authors} /> : null}</Part>
      <Part title="When and where">{coverage(meta).length ? <Lines lines={coverage(meta)} /> : null}</Part>
      <Part title="Subjects">{meta.subjects.length ? <Subjects subjects={meta.subjects} /> : null}</Part>
      <Part title="How it was collected">{Paragraphs({ text: meta.collection })}</Part>
      <Part title="Limitations">{Paragraphs({ text: meta.limitations })}</Part>
      <Part title="Biases">{Paragraphs({ text: meta.biases })}</Part>
      <Part title="Intended uses">{Paragraphs({ text: meta.intended_uses })}</Part>
    </>
  );
}
