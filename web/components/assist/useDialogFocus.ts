"use client";

import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusables(node: HTMLElement | null): HTMLElement[] {
  if (!node) return [];
  return Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => !el.hasAttribute("disabled") && el.getAttribute("aria-hidden") !== "true",
  );
}

/**
 * Dialogue accessible au clavier : à l'ouverture le focus entre dans le
 * dialogue (élément `initial` ou premier élément actif), Échap le ferme, la
 * tabulation reste à l'intérieur quand `trap` est vrai, et le focus revient à
 * l'élément d'origine à la fermeture. Sans cela, une personne au clavier ou au
 * lecteur d'écran restait derrière la fenêtre ouverte.
 */
export function useDialogFocus<T extends HTMLElement>(
  open: boolean,
  onEscape?: () => void,
  options: { initial?: RefObject<HTMLElement | null>; trap?: boolean; restore?: boolean } = {},
) {
  const ref = useRef<T | null>(null);
  const escapeRef = useRef(onEscape);
  escapeRef.current = onEscape;
  const { initial, trap = true, restore = true } = options;

  useEffect(() => {
    if (!open) return;
    const node = ref.current;
    const previous = typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
    const target = initial?.current || focusables(node)[0] || node;
    target?.focus({ preventScroll: true });
    // Dernière façon d'interagir : le focus rendu à la fermeture n'affiche son
    // anneau qu'après une utilisation au clavier.
    let usedKeyboard = false;
    const onPointer = () => {
      usedKeyboard = false;
    };
    const onAnyKey = (event: KeyboardEvent) => {
      if (event.key === "Tab" || event.key === "Enter" || event.key === " " || event.key === "Escape") usedKeyboard = true;
    };
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onAnyKey, true);

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (!escapeRef.current) return;
        event.stopPropagation();
        event.preventDefault();
        escapeRef.current();
        return;
      }
      if (event.key !== "Tab" || !trap) return;
      const items = focusables(node);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    node?.addEventListener("keydown", onKey);
    return () => {
      node?.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onAnyKey, true);
      // Après un clic, le focus revient sans anneau visible (le clavier, lui, le garde) :
      // un épais contour sur le déclencheur à chaque fermeture déroutait.
      if (restore && previous && document.contains(previous)) {
        previous.focus({ preventScroll: true, focusVisible: usedKeyboard } as FocusOptions);
      }
    };
    // `initial` est une référence stable ; seule l'ouverture relance l'effet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, trap, restore]);

  return ref;
}

/**
 * Navigation clavier d'un menu (`role="menu"`) : flèches haut et bas, Début,
 * Fin ; Échap et Tab ferment le menu et rendent la main au déclencheur.
 */
export function onMenuKeyDown(event: ReactKeyboardEvent<HTMLElement>, onClose: () => void) {
  const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])'));
  if (!items.length) return;
  const index = items.indexOf(document.activeElement as HTMLElement);
  const move = (next: number) => {
    event.preventDefault();
    items[(next + items.length) % items.length]?.focus();
  };
  switch (event.key) {
    case "ArrowDown":
      move(index + 1);
      break;
    case "ArrowUp":
      move(index - 1);
      break;
    case "Home":
      move(0);
      break;
    case "End":
      move(items.length - 1);
      break;
    case "Escape":
      event.preventDefault();
      onClose();
      break;
    case "Tab":
      onClose();
      break;
    default:
      break;
  }
}
