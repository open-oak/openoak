"use client";

import { useEffect } from "react";
import colors from "./colors.json";

export function ThemeColorSync() {
  useEffect(() => {
    const html = document.documentElement;
    const sync = () => {
      const mode = html.classList.contains("dark") ? "dark" : html.classList.contains("light") ? "light" : null;
      if (!mode) return;
      const color = colors[mode];
      // Update both media variants so the resolved app mode wins on either
      // system setting, while the initial HTML still has the media fallback.
      for (const meta of document.head.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
        if (meta.content !== color) meta.content = color;
      }
    };

    const observer = new MutationObserver(sync);
    observer.observe(html, { attributes: true, attributeFilter: ["class"] });
    // Next can replace the viewport metadata during navigation.
    observer.observe(document.head, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["content"],
    });
    sync();
    return () => observer.disconnect();
  }, []);

  return null;
}
