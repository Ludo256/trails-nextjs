"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

export function LocalTimestamp({ value }: { value: Date }) {
  const iso = value.toISOString();
  const local = useSyncExternalStore(
    subscribe,
    () => new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso)),
    () => iso,
  );

  return <time dateTime={iso}>{local}</time>;
}
