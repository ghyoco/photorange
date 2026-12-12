export type LiveSignal = {
  session: string;
  target?: string;
  description?: { type: "offer" | "answer"; sdp: string };
};

export function validSignal(value: unknown): value is LiveSignal {
  if (!value || typeof value !== "object" || !("session" in value))
    return false;
  const { session, target, description } = value as LiveSignal;
  const validId = (id: unknown) =>
    typeof id === "string" && /^[0-9a-f-]{36}$/.test(id);
  if (!validId(session)) return false;
  if (description === undefined) return target === undefined;
  return (
    validId(target) &&
    Boolean(description) &&
    (description.type === "offer" || description.type === "answer") &&
    typeof description.sdp === "string" &&
    description.sdp.length <= 24_000
  );
}
