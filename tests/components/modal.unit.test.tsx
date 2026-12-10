import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { Modal } from "@/app/components/modal";

beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.setAttribute("open", "");
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.removeAttribute("open");
    },
  });
});

describe("Modal", () => {
  test("opens as an accessible dialog with composed content", async () => {
    render(
      <Modal open onClose={vi.fn()} title="Edit trail" description="Update trail details">
        <button type="button">Save</button>
      </Modal>,
    );

    const dialog = await screen.findByRole("dialog", { name: "Edit trail" });
    expect(dialog).toHaveAccessibleDescription("Update trail details");
    expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
  });

  test("keeps the portal area unclipped while the modal content can scroll", async () => {
    render(<Modal open onClose={vi.fn()} title="Edit trail"><p>Details</p></Modal>);

    const dialog = await screen.findByRole("dialog", { name: "Edit trail" });
    const content = screen.getByText("Details").closest(".overflow-y-auto");
    expect(dialog).toHaveClass("overflow-visible");
    expect(content).toHaveClass("max-h-[90vh]", "overflow-y-auto");
    expect(dialog).toContainElement(content);
  });

  test("closes when the controlled open prop changes to false", async () => {
    const onClose = vi.fn();
    const { rerender } = render(<Modal open onClose={onClose} title="Edit trail"><p>Details</p></Modal>);
    const dialog = await screen.findByRole("dialog", { name: "Edit trail" });

    rerender(<Modal open={false} onClose={onClose} title="Edit trail"><p>Details</p></Modal>);

    await waitFor(() => expect(dialog).not.toHaveAttribute("open"));
    expect(onClose).not.toHaveBeenCalled();
  });

  test("can reopen immediately after closing", () => {
    const onClose = vi.fn();
    const { rerender } = render(<Modal open onClose={onClose} title="Edit trail">Details</Modal>);
    const dialog = screen.getByRole("dialog", { name: "Edit trail" });

    rerender(<Modal open={false} onClose={onClose} title="Edit trail">Details</Modal>);
    rerender(<Modal open onClose={onClose} title="Edit trail">Details</Modal>);

    expect(dialog).toHaveAttribute("open");
    expect(screen.getByRole("dialog", { name: "Edit trail" })).toBe(dialog);
    expect(onClose).not.toHaveBeenCalled();
  });

  test("requests closure from the close button, Escape, and backdrop", async () => {
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Edit trail">
        <p>Dialog content</p>
      </Modal>,
    );

    const dialog = await screen.findByRole("dialog", { name: "Edit trail" });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    fireEvent.click(dialog);

    expect(onClose).toHaveBeenCalledTimes(3);
  });

  test("does not dismiss when content is clicked", async () => {
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Edit trail">
        <p>Dialog content</p>
      </Modal>,
    );

    fireEvent.click(await screen.findByText("Dialog content"));

    expect(onClose).not.toHaveBeenCalled();
  });
});
