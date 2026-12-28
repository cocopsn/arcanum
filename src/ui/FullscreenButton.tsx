"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Expand in place so editors, their selection and players stay mounted. The document
 * owns native fullscreen so child dialogs and portals can still open above the panel. */
export function usePanelFullscreen() {
  const [expanded, setExpanded] = useState(false);
  const ownsScreen = useRef(false);
  const leave = useCallback(() => {
    if (ownsScreen.current && document.fullscreenElement === document.documentElement) {
      void document.exitFullscreen().catch(() => {});
    }
    ownsScreen.current = false;
  }, []);

  useEffect(() => {
    function changed() {
      if (ownsScreen.current && !document.fullscreenElement) {
        ownsScreen.current = false;
        setExpanded(false);
      }
    }
    document.addEventListener("fullscreenchange", changed);
    return () => {
      document.removeEventListener("fullscreenchange", changed);
      leave();
    };
  }, [leave]);

  function toggle() {
    setExpanded(!expanded);
    if (expanded) return leave();
    if (!document.fullscreenEnabled || document.fullscreenElement) return;
    ownsScreen.current = true;
    void document.documentElement.requestFullscreen().catch(() => {
      // Unsupported/denied: the panel still fills the viewport.
      ownsScreen.current = false;
    });
  }
  return { expanded, toggle };
}

export function FullscreenButton({ screen, className }: { screen: ReturnType<typeof usePanelFullscreen>; className: string }) {
  const label = screen.expanded ? "Salir de pantalla completa" : "Pantalla completa";
  return (
    <button type="button" className={className} aria-label={label} title={label} aria-pressed={screen.expanded} onClick={screen.toggle}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d={screen.expanded ? "M9 3v6H3 M15 3v6h6 M3 15h6v6 M21 15h-6v6" : "M9 3H3v6 M15 3h6v6 M3 15v6h6 M21 15v6h-6"} />
      </svg>
    </button>
  );
}
