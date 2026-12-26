import type { Actor } from "../../application/access/roles";
import type { Authenticate } from "../../application/entry-point";
import type { SessionStore } from "./session-store";

function isActor(value: unknown): value is Actor {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { id?: unknown }).id === "string" &&
    typeof (value as { role?: unknown }).role === "string"
  );
}

export function authenticateWithSession(session: SessionStore): Authenticate {
  return (call) => {
    const sessionData = session.readSession(call.headers);
    return isActor(sessionData) ? sessionData : null;
  };
}
