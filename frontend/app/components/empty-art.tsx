import type { ReactNode } from "react";

/** Small pictures for empty and missing pages, in the field's language: a sprout that grows where nothing is yet,
 * and a lens that sweeps bare soil when a search or address finds nothing. Decoration only (aria-hidden); the
 * words beside them carry the meaning. They move once and stop, and stand still under reduced motion. */
export type EmptyKind = "sprout" | "search";

function Soil() {
  return (
    <>
      <path className="empty-soil" d="M14 98 Q60 86 106 98" />
      <path className="empty-furrow" d="M24 106 H96 M38 113 H82" />
    </>
  );
}

function Sprout() {
  return (
    <>
      <path className="empty-stem" pathLength={1} d="M60 95 C60 80 58 68 61 52" />
      <path className="empty-leaf left" d="M60 70 C48 70 40 62 38 52 C50 52 58 58 60 70 Z" />
      <path className="empty-leaf right" d="M61 60 C72 58 80 50 82 40 C70 40 62 47 61 60 Z" />
    </>
  );
}

function Lens() {
  return (
    <g className="empty-lens">
      <circle cx={52} cy={58} r={17} />
      <path d="M64 70 L78 84" />
    </g>
  );
}

function EmptyArt({ kind }: { kind: EmptyKind }) {
  return (
    <svg className="empty-art" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
      <circle className="empty-sky" cx={60} cy={62} r={52} />
      <Soil />
      {kind === "sprout" ? <Sprout /> : <Lens />}
    </svg>
  );
}

/** An empty or nothing-found state: the picture, then the words and the one thing to do. */
export function EmptyState({ kind, children }: { kind: EmptyKind; children: ReactNode }) {
  return (
    <div className="empty-state">
      <EmptyArt kind={kind} />
      <div>{children}</div>
    </div>
  );
}

/** "404" planted as seedlings in a plot seen from above: three digits on a 3 by 5 grid of seed holes, the lens
 * sweeping over it looking for the page. Decoration (aria-hidden): the heading beside it says the page isn't found. */
const DIGITS: Record<"4" | "0", number[][]> = {
  "4": [[1, 0, 1], [1, 0, 1], [1, 1, 1], [0, 0, 1], [0, 0, 1]],
  "0": [[1, 1, 1], [1, 0, 1], [1, 0, 1], [1, 0, 1], [1, 1, 1]],
};
const CELL = 22;

function Seedling({ x, y, wave }: { x: number; y: number; wave: number }) {
  return (
    <g transform={`translate(${String(x)} ${String(y)})`}>
      <g className={`lost-seedling d${String(wave)}`}>
        <path className="lost-leaf" d="M0 0 C-8 -2 -10 -9 -9 -12 C-4 -11 0 -6 0 0 Z" />
        <path className="lost-leaf right" d="M0 0 C8 -2 10 -9 9 -12 C4 -11 0 -6 0 0 Z" />
      </g>
    </g>
  );
}

export function LostArt() {
  const cells: { x: number; y: number; on: boolean; col: number }[] = [];
  (["4", "0", "4"] as const).forEach((digit, d) => {
    DIGITS[digit].forEach((row, r) => {
      row.forEach((bit, c) => {
        const col = d * 4 + c;
        // A wider path between digits than between the holes of one digit, so the number reads.
        cells.push({ x: 36 + (d * 3 + c) * CELL + d * 30, y: 52 + r * CELL, on: bit === 1, col });
      });
    });
  });
  return (
    <svg className="lost-art" viewBox="0 0 320 200" aria-hidden="true" focusable="false">
      <rect className="lost-plot" x={18} y={26} width={284} height={150} rx={14} />
      {[0, 1, 2].map((d) => (
        <rect key={d} className="lost-bed" x={24 + d * (3 * CELL + 30)} y={36} width={3 * CELL + 2} height={5 * CELL + 10} rx={8} />
      ))}
      {cells.map(({ x, y, on, col }) =>
        on ? <Seedling key={`${String(x)},${String(y)}`} x={x} y={y} wave={col} /> : <circle key={`${String(x)},${String(y)}`} className="lost-seed" cx={x} cy={y - 2} r={2.2} />,
      )}
      <g className="lost-lens">
        <circle cx={0} cy={0} r={24} />
        <path d="M17 17 L32 32" />
      </g>
    </svg>
  );
}

/** Sent for review: a seed drops into the soil and sprouts, then the curator's lens comes to look at it and stays,
 * gently, for as long as the review takes. Decoration (aria-hidden): the status line beside it says what happened. */
export function PlantedArt() {
  return (
    <svg className="planted-art" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
      <circle className="empty-sky" cx={60} cy={62} r={52} />
      <Soil />
      <path className="planted-ripple" d="M44 96 Q60 90 76 96" />
      <ellipse className="planted-seed" cx={60} cy={92} rx={4} ry={5.5} />
      <g className="planted-sprout">
        <Sprout />
      </g>
      <g className="planted-lens">
        <circle cx={0} cy={0} r={13} />
        <path d="M9 9 L20 20" />
      </g>
    </svg>
  );
}
