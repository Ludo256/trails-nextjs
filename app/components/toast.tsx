"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { translations } from "@/src/lib/translations";
import { useLocale } from "./locale-provider";

type ToastType = "success" | "warning" | "error";
type ToastMessage = { type: ToastType; message: string };
type Toast = ToastMessage & { id: number };

const ToastContext = createContext<((toast: ToastMessage) => void) | null>(null);
const SUCCESS_DURATION = 5000;

const appearance: Record<ToastType, { className: string; icon: string }> = {
  success: { className: "border-emerald-300 bg-emerald-50 text-emerald-950", icon: "✓" },
  warning: { className: "border-amber-300 bg-amber-50 text-amber-950", icon: "!" },
  error: { className: "border-red-300 bg-red-50 text-red-950", icon: "×" },
};

function ToastItem({ toast, dismiss }: { toast: Toast; dismiss: (id: number) => void }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const remaining = useRef(SUCCESS_DURATION);
  const closeLabel = translations[useLocale()].close;

  useEffect(() => {
    if (toast.type !== "success" || hovered || focused) return;

    const started = Date.now();
    const timer = window.setTimeout(() => dismiss(toast.id), remaining.current);
    return () => {
      window.clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (Date.now() - started));
    };
  }, [toast.id, toast.type, dismiss, hovered, focused]);

  return (
    <div
      className={`pointer-events-auto flex items-start gap-3 rounded-xl border p-4 shadow-lg ${appearance[toast.type].className}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      <span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-current font-bold">
        {appearance[toast.type].icon}
      </span>
      <p role={toast.type === "error" ? "alert" : "status"} className="min-w-0 flex-1 break-words pt-0.5 text-sm font-medium">
        {toast.message}
      </p>
      <button
        type="button"
        aria-label={closeLabel}
        onClick={() => dismiss(toast.id)}
        className="shrink-0 rounded p-1 leading-none hover:bg-black/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
      >
        <span aria-hidden="true">×</span>
      </button>
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(0);
  const showToast = useCallback((toast: ToastMessage) => {
    const id = nextId.current++;
    setToasts((current) => [...current, { ...toast, id }]);
  }, []);
  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={showToast}>
      {children}
      <div className="fixed right-4 bottom-4 left-4 z-50 flex max-h-[calc(100dvh-2rem)] flex-col gap-2 overflow-y-auto sm:left-auto sm:w-96">
        {toasts.map((toast) => <ToastItem key={toast.id} toast={toast} dismiss={dismiss} />)}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const showToast = useContext(ToastContext);
  if (!showToast) throw new Error("useToast must be used within a ToastProvider");
  return showToast;
}
