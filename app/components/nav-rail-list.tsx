"use client";

import type { ReactNode } from "react";

export function NavRailList({ children }: { children: ReactNode }) {
  return (
    <ul
      className="nav-rail grid grid-cols-3 gap-1 px-1 py-3 min-[480px]:grid-cols-6 sm:sticky sm:top-0 sm:flex sm:flex-col sm:gap-2 sm:px-2 sm:py-6"
      onPointerMove={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        event.currentTarget.style.setProperty("--rail-x", `${event.clientX - rect.left}px`);
        event.currentTarget.style.setProperty("--rail-y", `${event.clientY - rect.top}px`);
      }}
    >
      {children}
    </ul>
  );
}
