import { useState } from "react";
import { useHydrated } from "./form";
import { type Lang, highlight } from "./highlight";

function CopyIcon({ done }: { done: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {done ? (
        <path d="m5 12.5 4.5 4.5L19 7.5" />
      ) : (
        <>
          <rect x="9" y="9" width="11" height="11" rx="2" />
          <path d="M5 15V5a2 2 0 0 1 2-2h8" />
        </>
      )}
    </svg>
  );
}

/** A command or configuration as AI assistants show code: a dark panel, what it is at the top left, Copy at the top right. */
export function CodeBlock({ label, lang, code }: { label: string; lang: Lang; code: string }) {
  const hydrated = useHydrated(); // the clipboard needs the browser
  const [copied, setCopied] = useState(false);
  function copy() {
    void navigator.clipboard.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => {
        setCopied(false);
      }, 2000);
    });
  }
  return (
    <figure className="code-block" data-lang={lang}>
      <figcaption>
        <span>{label}</span>
        <button type="button" disabled={!hydrated} onClick={copy} aria-label={`Copy ${label.toLowerCase()}`}>
          <CopyIcon done={copied} />
          <span aria-hidden="true">{copied ? "Copied" : "Copy"}</span>
        </button>
        <span role="status" className="visually-hidden">
          {copied ? "Copied" : null}
        </span>
      </figcaption>
      <pre>
        <code>
          {highlight(code, lang).map((piece, i) =>
            piece.kind === "plain" ? (
              piece.text
            ) : (
              <span key={i} className={`tok-${piece.kind}`}>
                {piece.text}
              </span>
            ),
          )}
        </code>
      </pre>
    </figure>
  );
}
