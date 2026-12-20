/** The home search box: "/" jumps to it (as on GBIF, data.europa.eu and GitHub), and results follow the typing
 * once three letters are in (as on Zenodo and HDX). Without JavaScript the Search button still submits the form. */
import { type ChangeEvent, useEffect, useRef } from "react";
import { useSubmit } from "react-router";

const WAIT = 400; // ms after the last key, so one search runs per pause, not per letter
const LETTERS = 3; // shorter words match too much to be useful; clearing the box shows everything again

const typing = (target: EventTarget | null) => target instanceof HTMLElement && target.closest("input, textarea, select, [contenteditable]") !== null;
const plain = (event: KeyboardEvent) => event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey;
const ready = (words: string) => words.length === 0 || words.length >= LETTERS;

export function useSearchBox(id: string): (event: ChangeEvent<HTMLInputElement>) => void {
  const submit = useSubmit();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    const jump = (event: KeyboardEvent) => {
      if (!plain(event) || typing(event.target)) return; // not while typing somewhere else
      event.preventDefault();
      document.getElementById(id)?.focus();
    };
    document.addEventListener("keydown", jump);
    return () => {
      document.removeEventListener("keydown", jump);
      clearTimeout(timer.current);
    };
  }, [id]);
  return (event) => {
    const { form, value } = event.currentTarget;
    clearTimeout(timer.current);
    if (!form || !ready(value.trim())) return;
    // replace: a pause in typing is not a page the Back button should step through
    timer.current = setTimeout(() => void submit(form, { replace: true, preventScrollReset: true }), WAIT);
  };
}
