import { adapter } from "fuchsiajs";
import { demoPeople } from "../../../demo-people.ts";
import { NameLookup } from "../ports/name-lookup.ts";

export const demoNameLookup = adapter(NameLookup, {
  async nameOf(personId) {
    return demoPeople.find(({ id }) => id === personId)?.name ?? "Someone";
  },
});
