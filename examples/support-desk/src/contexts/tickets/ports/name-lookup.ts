import { readPort } from "onaceajs";

export const NameLookup = readPort<{
  nameOf(personId: string): Promise<string>;
}>("NameLookup");
