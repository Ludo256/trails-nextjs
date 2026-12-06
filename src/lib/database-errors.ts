export function isForeignKeyViolation(error: unknown): boolean {
  let current = error;
  while (current instanceof Error) {
    if ("code" in current && (current.code === "23503" || current.code === "23001")) return true;
    current = current.cause;
  }
  return false;
}
