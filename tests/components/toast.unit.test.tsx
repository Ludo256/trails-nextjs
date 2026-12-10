import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { LocaleProvider } from "@/app/components/locale-provider";
import { ToastProvider, useToast } from "@/app/components/toast";

function Trigger() {
  const showToast = useToast();
  return (
    <>
      <button onClick={() => showToast({ type: "success", message: "Item saved" })}>Success</button>
      <button onClick={() => showToast({ type: "warning", message: "Monthly limit reached" })}>Warning</button>
      <button onClick={() => showToast({ type: "error", message: "Couldn't download" })}>Error</button>
    </>
  );
}

afterEach(() => {
  vi.useRealTimers();
});

describe("toast notifications", () => {
  test("renders each kind, announces its message, and dismisses individually", () => {
    render(<ToastProvider><Trigger /></ToastProvider>);
    fireEvent.click(screen.getByText("Success"));
    fireEvent.click(screen.getByText("Warning"));
    fireEvent.click(screen.getByText("Error"));

    expect(screen.getAllByRole("status")).toHaveLength(2);
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't download");
    const success = screen.getByText("Item saved").parentElement!;
    const warning = screen.getByText("Monthly limit reached").parentElement!;
    const error = screen.getByText("Couldn't download").parentElement!;
    expect(success).toHaveClass("bg-emerald-50");
    expect(warning).toHaveClass("bg-amber-50");
    expect(error).toHaveClass("bg-red-50");

    fireEvent.click(within(warning).getByRole("button", { name: "Close" }));
    expect(screen.queryByText("Monthly limit reached")).not.toBeInTheDocument();
    expect(screen.getByText("Item saved")).toBeInTheDocument();
    expect(screen.getByText("Couldn't download")).toBeInTheDocument();
  });

  test("expires success messages after five seconds but keeps warnings and errors", () => {
    vi.useFakeTimers();
    render(<ToastProvider><Trigger /></ToastProvider>);
    fireEvent.click(screen.getByText("Success"));
    fireEvent.click(screen.getByText("Warning"));
    fireEvent.click(screen.getByText("Error"));

    act(() => vi.advanceTimersByTime(4999));
    expect(screen.getByText("Item saved")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByText("Item saved")).not.toBeInTheDocument();
    expect(screen.getByText("Monthly limit reached")).toBeInTheDocument();
    expect(screen.getByText("Couldn't download")).toBeInTheDocument();
  });

  test("pauses the success timer while hovered or focused and resumes the remaining time", () => {
    vi.useFakeTimers();
    render(<ToastProvider><Trigger /></ToastProvider>);
    fireEvent.click(screen.getByText("Success"));
    const toast = screen.getByText("Item saved").parentElement!;
    const close = within(toast).getByRole("button", { name: "Close" });

    act(() => vi.advanceTimersByTime(1000));
    fireEvent.mouseEnter(toast);
    act(() => vi.advanceTimersByTime(6000));
    fireEvent.focus(close);
    fireEvent.mouseLeave(toast);
    act(() => vi.advanceTimersByTime(6000));
    expect(screen.getByText("Item saved")).toBeInTheDocument();
    fireEvent.blur(close);
    act(() => vi.advanceTimersByTime(3999));
    expect(screen.getByText("Item saved")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByText("Item saved")).not.toBeInTheDocument();
  });

  test("localizes the dismiss control", () => {
    render(<LocaleProvider locale="fr"><ToastProvider><Trigger /></ToastProvider></LocaleProvider>);
    fireEvent.click(screen.getByText("Error"));
    fireEvent.click(screen.getByRole("button", { name: "Fermer" }));
    expect(screen.queryByText("Couldn't download")).not.toBeInTheDocument();
  });

  test("keeps duplicate messages independent and clears timers on unmount", () => {
    vi.useFakeTimers();
    const { unmount } = render(<ToastProvider><Trigger /></ToastProvider>);
    fireEvent.click(screen.getByText("Success"));
    act(() => vi.advanceTimersByTime(1000));
    fireEvent.click(screen.getByText("Success"));
    expect(screen.getAllByText("Item saved")).toHaveLength(2);
    act(() => vi.advanceTimersByTime(4000));
    expect(screen.getAllByText("Item saved")).toHaveLength(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  test("requires a provider", () => {
    expect(() => render(<Trigger />)).toThrow("useToast must be used within a ToastProvider");
  });
});
