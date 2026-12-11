import { vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  getSession: vi.fn(),
  requireSession: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("@/src/db", () => ({ getDb: mocks.getDb }));
vi.mock("@/src/lib/auth-guard", () => ({ getSession: mocks.getSession, requireSession: mocks.requireSession }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));

export function getMocks() {
  return mocks;
}
