import { readPort } from "fuchsiajs";

export const NameLookup = readPort<{
  nameOf(personId: string): Promise<string>;
}>("NameLookup");
