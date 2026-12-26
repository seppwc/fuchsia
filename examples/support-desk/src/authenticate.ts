import type { Actor, EntryPointCall } from "fuchsiajs";

// Demo only: replace with real credential checks.
const actorsByAuthorization = new Map<unknown, Actor>([
  ["Bearer customer", { id: "cus_1", role: "customer" }],
  ["Bearer other-customer", { id: "cus_2", role: "customer" }],
  ["Bearer agent", { id: "agt_1", role: "agent" }],
]);

export function authenticate({ headers }: EntryPointCall): Actor | null {
  return actorsByAuthorization.get(headers?.authorization) ?? null;
}
