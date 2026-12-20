/** The For AI tools picture: an AI tool on the left asks, the hub's MCP server in the middle passes the question on,
 * the hub on the right answers with rows of data. Questions travel right along the top wire as the four tools'
 * names; answers come back along the bottom as little tables. Nothing travels into the hub's store: it only reads.
 * Decoration (aria-hidden): the page's text says all of this. */

const ASKS = ["search", "describe", "preview", "query"];

function Packet({ name, i }: { name: string; i: number }) {
  const width = name.length * 7.4 + 16;
  return (
    <g className={`mcp-ask a${String(i)}`}>
      <rect x={-width / 2} y={-11} width={width} height={22} rx={11} />
      <text y={4.5} textAnchor="middle">
        {name}
      </text>
    </g>
  );
}

/** A small table: a header bar and two rows of cells. */
function Rows({ i }: { i: number }) {
  return (
    <g className={`mcp-answer r${String(i)}`}>
      <rect className="mcp-answer-sheet" x={-15} y={-11} width={30} height={22} rx={3} />
      <rect className="mcp-answer-head" x={-15} y={-11} width={30} height={7} rx={3} />
      <path d="M-15 1.5 H15 M-15 6.5 H15 M-5 -4 V11 M5 -4 V11" />
    </g>
  );
}

export function McpFlow() {
  return (
    <svg className="mcp-flow" viewBox="0 0 720 190" aria-hidden="true" focusable="false">
      {/* The wires: asks along the top, answers along the bottom, both dashed and flowing their way. */}
      <path className="mcp-wire ask" d="M148 78 H572" />
      <path className="mcp-wire answer" d="M572 112 H148" />

      {/* Packets under the nodes, so they leave the bubble, pass through the gate and go into the hub. */}
      <g className="mcp-lane" transform="translate(0 78)">
        {ASKS.map((name, i) => (
          <Packet key={name} name={name} i={i} />
        ))}
      </g>
      <g className="mcp-lane" transform="translate(0 112)">
        {ASKS.map((name, i) => (
          <Rows key={name} i={i} />
        ))}
      </g>

      {/* The AI tool: a speech bubble with a spark in it. */}
      <g className="mcp-node" transform="translate(84 95)">
        <path className="mcp-bubble" d="M-52 -40 H52 Q62 -40 62 -30 V22 Q62 32 52 32 H-14 L-30 48 L-28 32 H-52 Q-62 32 -62 22 V-30 Q-62 -40 -52 -40 Z" />
        <path className="mcp-spark" d="M0 -24 L5 -9 L20 -4 L5 1 L0 16 L-5 1 L-20 -4 L-5 -9 Z" />
        <text className="mcp-label" y={74} textAnchor="middle">
          Your AI tool
        </text>
      </g>

      {/* The MCP server: a gate both wires pass through. */}
      <g className="mcp-node" transform="translate(360 95)">
        <rect className="mcp-gate" x={-46} y={-44} width={92} height={88} rx={18} />
        <text className="mcp-gate-text" y={6} textAnchor="middle">
          /mcp
        </text>
        <text className="mcp-label" y={74} textAnchor="middle">
          MCP server
        </text>
      </g>

      {/* The hub: three stalks over its stacked tables. */}
      <g className="mcp-node" transform="translate(636 95)">
        <rect className="mcp-store" x={-50} y={-4} width={100} height={18} rx={4} />
        <rect className="mcp-store" x={-50} y={18} width={100} height={18} rx={4} />
        <path className="mcp-stalk" d="M-24 -6 V-34 M0 -6 V-48 M24 -6 V-28" />
        <circle className="mcp-grain" cx={-24} cy={-38} r={6} />
        <circle className="mcp-grain found" cx={0} cy={-52} r={7} />
        <circle className="mcp-grain" cx={24} cy={-32} r={6} />
        <text className="mcp-label" y={74} textAnchor="middle">
          Data Hub
        </text>
      </g>

    </svg>
  );
}
