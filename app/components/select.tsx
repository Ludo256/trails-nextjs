"use client";

import * as SelectPrimitive from "@radix-ui/react-select";
import { useEffect, useRef, useState } from "react";

type SelectOption = { value: string; label: string };

export function Select({
  id,
  name,
  options,
  value,
  defaultValue,
  onValueChange,
  disabled,
  className = "",
  "aria-label": ariaLabel,
}: {
  id?: string;
  name?: string;
  options: SelectOption[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  disabled?: boolean;
  className?: string;
  "aria-label"?: string;
}) {
  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue ?? "");
  const initialValue = useRef(defaultValue ?? "");
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [portalContainer, setPortalContainer] = useState<HTMLElement | null>(null);
  const selectedValue = value ?? uncontrolledValue;

  useEffect(() => {
    const form = inputRef.current?.form;
    if (!form || value !== undefined) return;
    const reset = () => setUncontrolledValue(initialValue.current);
    form.addEventListener("reset", reset);
    return () => form.removeEventListener("reset", reset);
  }, [value]);

  return (
    <>
      {name && <input ref={inputRef} type="hidden" name={name} value={selectedValue} disabled={disabled} />}
      <SelectPrimitive.Root
        value={`option:${selectedValue}`}
        disabled={disabled}
        onOpenChange={(open) => {
          if (open) setPortalContainer(triggerRef.current?.closest("dialog") ?? null);
        }}
        onValueChange={(next) => {
          const nextValue = next.slice("option:".length);
          if (value === undefined) setUncontrolledValue(nextValue);
          onValueChange?.(nextValue);
        }}
      >
        <SelectPrimitive.Trigger
          ref={triggerRef}
          id={id}
          aria-label={ariaLabel}
          className={`flex min-w-0 items-center justify-between gap-3 rounded-lg border border-stone-300 bg-white px-3 py-2 text-left text-sm text-stone-900 transition hover:border-stone-400 hover:bg-stone-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-60 ${className}`}
        >
          <span className="min-w-0 flex-1 truncate"><SelectPrimitive.Value /></span>
          <SelectPrimitive.Icon>
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4 shrink-0 text-stone-500">
              <path d="m5 7.5 5 5 5-5" />
            </svg>
          </SelectPrimitive.Icon>
        </SelectPrimitive.Trigger>
        <SelectPrimitive.Portal container={portalContainer}>
          <SelectPrimitive.Content position="popper" sideOffset={4} className="z-50 max-h-[var(--radix-select-content-available-height)] min-w-[var(--radix-select-trigger-width)] max-w-[var(--radix-select-content-available-width)] overflow-hidden rounded-xl border border-stone-200 bg-white p-1 text-sm text-stone-900 shadow-lg">
            <SelectPrimitive.Viewport className="max-h-64">
              {options.map((option) => (
                <SelectPrimitive.Item key={option.value} value={`option:${option.value}`} className="relative flex cursor-default select-none items-center rounded-lg py-2 pl-3 pr-9 outline-none data-[highlighted]:bg-emerald-50 data-[highlighted]:text-emerald-900">
                  <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
                  <SelectPrimitive.ItemIndicator className="absolute right-3">
                    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4">
                      <path d="m4 10 4 4 8-8" />
                    </svg>
                  </SelectPrimitive.ItemIndicator>
                </SelectPrimitive.Item>
              ))}
            </SelectPrimitive.Viewport>
          </SelectPrimitive.Content>
        </SelectPrimitive.Portal>
      </SelectPrimitive.Root>
    </>
  );
}
