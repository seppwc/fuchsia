import { readPort } from "fuchsiajs";

export interface Account {
  readonly id: string;
  readonly name: string;
  readonly role: string;
}

export const AccountLookup = readPort<{
  findById(accountId: string): Promise<Account | null>;
}>("AccountLookup");
