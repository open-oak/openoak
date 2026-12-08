"use client";

import { useEffect, useRef, useState } from "react";
import { preload } from "react-dom";
import { wallpaperImageUrl } from "./catalogue";

export function WallpaperLayers({
  background,
  initialBackground = background ?? null,
  className,
  duration = 220,
}: {
  background: string | null | undefined;
  initialBackground?: string | null;
  className: string;
  duration?: number;
}) {
  const [initial] = useState(initialBackground);
  const committed = useRef(initialBackground);
  const baseLayer = useRef<HTMLDivElement>(null);
  const incomingLayer = useRef<HTMLDivElement>(null);

  // Next emits an image preload for the first wallpaper during server rendering.
  const initialUrl = initial && wallpaperImageUrl(initial);
  if (initialUrl) preload(initialUrl, { as: "image", fetchPriority: "high" });

  useEffect(() => {
    const base = baseLayer.current;
    const incoming = incomingLayer.current;
    // Todo can render the initial page before the client store is ready.
    if (!base || !incoming || background === undefined || background === committed.current) return;

    let cancelled = false;
    let animation: Animation | undefined;

    const changeWallpaper = async () => {
      const url = background && wallpaperImageUrl(background);
      if (url) {
        const image = new Image();
        image.src = url;
        try {
          await image.decode();
        } catch {
          return; // A failed replacement leaves the committed image visible.
        }
      }
      if (cancelled) return;

      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        if (background) incoming.style.background = background;
        const layer = background ? incoming : base;
        const opacity = background ? [0, 1] : [1, 0];
        animation = layer.animate({ opacity }, { duration, easing: "ease", fill: "both" });
        try {
          await animation.finished;
        } catch {
          return; // The effect cleanup cancelled a stale transition.
        }
        if (cancelled) return;
      }

      base.style.background = background ?? "";
      committed.current = background;
      incoming.style.background = "";
      animation?.cancel();
    };

    void changeWallpaper();
    return () => {
      cancelled = true;
      animation?.cancel();
      incoming.style.background = "";
    };
  }, [background, duration]);

  return (
    <>
      <div aria-hidden ref={baseLayer} className={className} style={{ background: initial ?? undefined }} />
      <div aria-hidden ref={incomingLayer} className={className} />
    </>
  );
}
