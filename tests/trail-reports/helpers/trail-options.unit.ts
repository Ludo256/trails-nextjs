import { beforeEach, vi } from "vitest";
import { getMocks } from "./option-action-mocks";

export function setupOptionUnit() {
  const mocks = getMocks();
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireSession.mockResolvedValue({ user: { id: "owner" } });
  });
}
