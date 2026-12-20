import { type RefObject, useEffect, useRef, useState } from "react";

/** The home band's picture: a row of sorghum and millet in semi-arid soil, of different heights like a bar chart,
 * and a search lens that settles on one ripe head. Decoration only (aria-hidden); it plays once on load, then sways,
 * and stands still for anyone who asks for reduced motion. Classes only, no style attributes: the CSP has no
 * 'unsafe-inline' for styles (scripts may still set styles through the CSSOM, which is how the live parts move).
 *
 * Live, once the page runs: the row leans away from the pointer like a breeze passing through it, and the lens
 * moves along the row to a different head as the search box changes, so typing visibly "searches the field". */

type Stalk = { x: number; top: number; bend: number; kind: "sorghum" | "millet"; back?: boolean };

const SOIL = 262;

// Hand-placed so the row rises and falls like a chart, with a back row for depth.
const STALKS: Stalk[] = [
  { x: 36, top: 168, bend: -4, kind: "millet", back: true },
  { x: 72, top: 128, bend: 5, kind: "sorghum" },
  { x: 110, top: 150, bend: -3, kind: "millet" },
  { x: 146, top: 96, bend: 6, kind: "sorghum", back: true },
  { x: 182, top: 118, bend: -5, kind: "sorghum" },
  { x: 220, top: 140, bend: 4, kind: "millet", back: true },
  { x: 258, top: 84, bend: -4, kind: "sorghum" },
  { x: 296, top: 112, bend: 5, kind: "millet" },
  { x: 334, top: 66, bend: -6, kind: "sorghum" },
  { x: 372, top: 104, bend: 4, kind: "millet", back: true },
  { x: 410, top: 90, bend: -3, kind: "sorghum" },
  { x: 448, top: 132, bend: 5, kind: "millet" },
  { x: 486, top: 110, bend: -4, kind: "sorghum", back: true },
  { x: 522, top: 146, bend: 3, kind: "millet" },
];

/** The stalk the lens finds first: the tallest, ripe and orange. */
const FOUND = 8;
const TALLEST: Stalk = { x: 334, top: 66, bend: -6, kind: "sorghum" };
const stalkAt = (i: number): Stalk => STALKS[i] ?? TALLEST;

/** Where the lens sits over a stalk's head: x + bend, top, lifted to the grains' centre. */
const lensAt = (i: number) => ({ x: stalkAt(i).x + stalkAt(i).bend, y: stalkAt(i).top - 6 });
const FOUND_AT = lensAt(FOUND);

/** Front-row stalks only: the lens looks at heads it can be seen over. */
const FRONT = STALKS.flatMap((s, i) => (s.back ? [] : [i]));

/** The same words always land on the same head; an empty box goes back to the tallest. */
function stalkFor(words: string): number {
  const text = words.trim().toLowerCase();
  if (!text) return FOUND;
  let hash = 7;
  for (const ch of text) hash = (hash * 31 + ch.charCodeAt(0)) % 9973;
  return FRONT[hash % FRONT.length] ?? FOUND;
}

/** Motes of grain lifting off these heads, as data rising from the field; each drifts on its own clock. */
const MOTES = [1, 2, 3, 4, 6, 7, 8, 10, 11, 12];

// Sorghum's loose panicle: grains around an oval, densest at the middle.
const GRAINS: [number, number, number][] = [
  [0, -22, 3.4], [-5, -16, 3.6], [5, -16, 3.6], [-7, -9, 3.8], [0, -10, 4], [7, -9, 3.8],
  [-6, -2, 3.8], [1, -3, 4], [7, -2, 3.6], [-3, 4, 3.4], [4, 4, 3.4], [0, 9, 3],
];

function Head({ kind, found }: { kind: Stalk["kind"]; found: boolean }) {
  const cls = `field-head${found ? " is-found" : ""}`;
  if (kind === "millet") {
    return (
      <g className={cls}>
        <rect x={-4.5} y={-30} width={9} height={34} rx={4.5} />
      </g>
    );
  }
  return (
    <g className={cls}>
      {GRAINS.map(([cx, cy, r]) => (
        <circle key={`${String(cx)},${String(cy)}`} cx={cx} cy={cy} r={r} />
      ))}
    </g>
  );
}

/** One plant: a stem that draws itself up from the soil, two leaves, then its head. */
function Plant({ stalk, index, found }: { stalk: Stalk; index: number; found: boolean }) {
  const { x, top, bend, kind, back } = stalk;
  const tipX = x + bend;
  const midY = (SOIL + top) / 2;
  const leafY = SOIL - (SOIL - top) * 0.38;
  const side = index % 2 ? 1 : -1;
  return (
    // The outer group leans with the breeze (set from script); the inner one keeps its own sway.
    <g className="field-lean" data-x={x}>
    <g className={`field-plant w${String(index % 7)}${back ? " is-back" : ""}`}>
      <path className="field-stem" pathLength={1} d={`M${String(x)} ${String(SOIL)} Q${String(x + bend * 0.2)} ${String(midY)} ${String(tipX)} ${String(top + 4)}`} />
      <path className="field-leaf" pathLength={1} d={`M${String(x)} ${String(leafY)} q${String(side * 16)} -14 ${String(side * 30)} -4`} />
      <path className="field-leaf" pathLength={1} d={`M${String(x + bend * 0.1)} ${String(leafY - 30)} q${String(-side * 14)} -12 ${String(-side * 26)} -2`} />
      <g transform={`translate(${String(tipX)} ${String(top)})`}>
        <Head kind={kind} found={found} />
      </g>
    </g>
    </g>
  );
}

/** The lens comes to rest over the found head, last of all; later it glides to whatever head the search picks. */
function Lens({ at }: { at: number }) {
  const ref = useRef<SVGGElement>(null);
  const first = useRef(at);
  const moved = at !== first.current;
  useEffect(() => {
    // The server draws it with the transform attribute; from here on CSS moves it, so it can glide.
    const { x, y } = lensAt(at);
    const lens = ref.current;
    if (!lens) return;
    lens.style.transform = `translate(${String(x)}px, ${String(y)}px)`;
    // Glide only after the first placement, or it would fly in from the corner on load.
    if (!lens.classList.contains("is-live")) requestAnimationFrame(() => {
        lens.classList.add("is-live");
      });
  }, [at]);
  return (
    <g ref={ref} className="field-lens-at" transform={`translate(${String(FOUND_AT.x)} ${String(FOUND_AT.y)})`}>
      {/* A ring that widens and fades each time the lens lands on a new head. */}
      {moved ? <circle key={at} className="field-ping" r={27} /> : null}
      <g className="field-lens">
        <circle r={27} />
        <path d="M19 19 L36 36" />
      </g>
    </g>
  );
}

/** A flock of three crossing the sky now and then: each bird two curves that flap. */
function Birds() {
  return (
    <g className="field-birds">
      {[
        [0, 0],
        [-30, 12],
        [-56, -8],
      ].map(([dx, dy], i) => (
        <g key={i} transform={`translate(${String(dx)} ${String(dy)})`}>
          <path className={`field-bird b${String(i)}`} d="M-11 0 Q-5.5 -7 0 0 Q5.5 -7 11 0" />
        </g>
      ))}
    </g>
  );
}

/** The search box this picture belongs beside, if the page has one: the lens follows what is typed there. */
function useSearchedStalk(): number {
  const [at, setAt] = useState(FOUND);
  useEffect(() => {
    const box = document.getElementById("q");
    if (!(box instanceof HTMLInputElement)) return;
    const follow = () => {
      setAt(stalkFor(box.value));
    };
    follow();
    box.addEventListener("input", follow);
    return () => {
      box.removeEventListener("input", follow);
    };
  }, []);
  return at;
}

/** Plants near the pointer lean away from it and spring back when it leaves: the breeze. Listens on the picture's
 * parent (the band), so passing over the headline stirs the row too. Pointer-only; nothing happens under reduced
 * motion or on touch, where there is no hover to follow. */
function useBreeze(svg: RefObject<SVGSVGElement | null>) {
  useEffect(() => {
    const root = svg.current;
    const area = root?.parentElement;
    if (!root || !area || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const plants = [...root.querySelectorAll<SVGGElement>(".field-lean")];
    let frame = 0;
    let pointer: number | null = null;
    const lean = () => {
      frame = 0;
      for (const plant of plants) {
        const gap = pointer === null ? Infinity : Number(plant.dataset.x) - pointer;
        // Lean away, strongest within ~70 units, gone by ~200; the sign says which way.
        const push = Math.abs(gap) > 200 ? 0 : Math.sign(gap) * 9 * Math.exp(-((gap / 90) ** 2));
        plant.style.transform = push ? `rotate(${push.toFixed(2)}deg)` : "";
      }
    };
    const move = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      const box = root.getBoundingClientRect();
      // Into the picture's own units (viewBox 560 wide, centred by preserveAspectRatio).
      const scale = Math.min(box.width / 560, box.height / 300);
      const left = box.left + (box.width - 560 * scale) / 2;
      pointer = (event.clientX - left) / scale;
      if (!frame) frame = requestAnimationFrame(lean);
    };
    const leave = () => {
      pointer = null;
      if (!frame) frame = requestAnimationFrame(lean);
    };
    area.addEventListener("pointermove", move);
    area.addEventListener("pointerleave", leave);
    return () => {
      area.removeEventListener("pointermove", move);
      area.removeEventListener("pointerleave", leave);
      cancelAnimationFrame(frame);
    };
  }, [svg]);
}

export function FieldArt() {
  const svg = useRef<SVGSVGElement>(null);
  const found = useSearchedStalk();
  useBreeze(svg);
  return (
    <svg ref={svg} className="field-art" viewBox="0 0 560 300" aria-hidden="true" focusable="false" preserveAspectRatio="xMidYMax meet">
      <circle className="field-sun" cx={492} cy={58} r={28} />
      <Birds />
      <g className="field-motes">
        {MOTES.map((stalk, i) => (
          <circle key={stalk} className={`field-mote m${String(i)}`} cx={lensAt(stalk).x} cy={lensAt(stalk).y - 2} r={2.2} />
        ))}
      </g>
      <g className="field-strata">
        <path pathLength={1} d="M0 276 C120 270 220 284 340 276 S500 270 560 278" />
        <path pathLength={1} d="M0 290 C140 284 260 296 380 289 S510 284 560 292" />
      </g>
      <path className="field-soil" pathLength={1} d={`M0 ${String(SOIL)} H560`} />
      <g className="field-row">
        {STALKS.map((stalk, i) => (
          <Plant key={stalk.x} stalk={stalk} index={i} found={i === found} />
        ))}
      </g>
      <Lens at={found} />
    </svg>
  );
}
