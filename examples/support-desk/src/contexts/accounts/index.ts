import { contract } from "fuchsiajs";
import { findAccountSchema } from "./schemas.ts";

export const Accounts = contract("accounts", {
  methods: { find: findAccountSchema },
});
