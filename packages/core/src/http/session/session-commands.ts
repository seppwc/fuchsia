import type { OperationDefinition } from "../../application/operations/operation";
import type { OperationOutcome } from "../../application/outcome";
import type { TypeIr } from "../../schema/type-ir";
import type { RequestHeaders } from "../http-message";
import type { SessionStore } from "./session-store";

export interface SessionCommandNames {
  /** A command whose output becomes the session. The output needs a string `id` and `role`. */
  readonly signIn: string;
  /** A command that ends the session. */
  readonly signOut?: string;
}

const TEXT_KINDS: ReadonlySet<TypeIr["kind"]> = new Set(["string", "id", "enum"]);

function describesActor(output: TypeIr): boolean {
  return (
    output.kind === "object" &&
    [output.fields.id, output.fields.role].every((field) => field && TEXT_KINDS.has(field.kind))
  );
}

/** Starts and ends sessions, so that commands do not have to know about cookies. */
export class SessionCommands {
  constructor(
    private readonly session: SessionStore,
    private readonly names: SessionCommandNames,
  ) {}

  /** Rejects names that are not commands, and a `signIn` that does not return an actor. */
  assertDefinedIn(operations: Readonly<Record<string, OperationDefinition>>): void {
    const { signIn, signOut } = this.names;
    for (const name of [signIn, signOut]) {
      if (name !== undefined && operations[name]?.kind !== "command") {
        throw new Error(`App option sessionCommands names "${name}", which is not a command.`);
      }
    }
    if (!describesActor(operations[signIn]!.output.toIr())) {
      throw new Error(
        `The output of "${signIn}" must have a string "id" and "role" to start a session.`,
      );
    }
  }

  /**
   * Whether another site is trying to sign the visitor in, which would let its
   * owner see what the visitor then does. There is no session yet, and so no CSRF token.
   */
  isForgedSignIn(name: string, headers: RequestHeaders): boolean {
    return name === this.names.signIn && headers["sec-fetch-site"] === "cross-site";
  }

  /** The `Set-Cookie` header for a finished command, or `null` to leave the session as it is. */
  cookieAfter(name: string, outcome: OperationOutcome): string | null {
    if (!outcome.ok) {
      return null;
    }
    switch (name) {
      case this.names.signIn:
        return this.session.createSessionCookie(outcome.data);
      case this.names.signOut:
        return this.session.clearSessionCookie();
      default:
        return null;
    }
  }
}
