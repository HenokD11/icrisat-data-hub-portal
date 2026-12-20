import { useEffect } from "react";

// The "⋯" row menus and the account menu are native <details>: these close them the way people expect a menu to close.
const MENUS = "details.action-menu[open], details.account-menu[open]";
const openMenus = () => [...document.querySelectorAll<HTMLDetailsElement>(MENUS)];

function closeOthers(keep: EventTarget | null) {
  for (const menu of openMenus()) if (!(keep instanceof Node && menu.contains(keep))) menu.open = false;
}

function onKey(event: KeyboardEvent) {
  if (event.key !== "Escape") return;
  for (const menu of openMenus()) {
    menu.open = false;
    menu.querySelector("summary")?.focus();
  }
}

const onPointer = (event: PointerEvent) => { closeOthers(event.target); };
// Opening one menu (by keyboard too) closes any other.
const onToggle = (event: Event) => { if (event.target instanceof HTMLDetailsElement && event.target.open && event.target.matches(MENUS)) closeOthers(event.target); };

/** A click outside, Escape or going to another page closes an open menu; only one is open at a time. */
export function useMenusClose(page: string) {
  // The header stays on screen across pages, so a link picked in a menu would otherwise leave it open.
  useEffect(() => {
    closeOthers(null);
  }, [page]);

  useEffect(() => {
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    document.addEventListener("toggle", onToggle, true); // toggle doesn't bubble
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("toggle", onToggle, true);
    };
  }, []);
}
