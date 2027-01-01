const SAFE_MESSAGE = /^[A-Z][A-Za-z0-9 ,.';-]{0,299}\.$/;

export function getUserMessage(cause: unknown, fallback: string): string {
  const message = cause instanceof Error ? cause.message : typeof cause === "string" ? cause : "";
  const trimmed = message.trim();
  return SAFE_MESSAGE.test(trimmed) ? trimmed : fallback;
}
