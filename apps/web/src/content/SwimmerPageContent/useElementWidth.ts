"use client";

import { useCallback, useRef, useState } from "react";

// The element's width on screen, kept current as it resizes. Charts draw at
// this width so their text keeps its size on a phone. `fallback` covers the
// first render and browsers without ResizeObserver.
export function useElementWidth<Target extends HTMLElement>(fallback: number) {
  const observerRef = useRef<ResizeObserver | null>(null);
  const [width, setWidth] = useState(fallback);

  // A callback ref, so an element that only appears later is measured too.
  const ref = useCallback((element: Target | null) => {
    observerRef.current?.disconnect();
    observerRef.current = null;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width > 0) setWidth(Math.round(entry.contentRect.width));
    });
    observer.observe(element);
    observerRef.current = observer;
  }, []);

  return { ref, width };
}
