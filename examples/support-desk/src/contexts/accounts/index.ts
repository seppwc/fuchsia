import { module } from "fuchsiajs";
import { findAccountSchema } from "./export.ts";

export const Accounts = module("accounts", {
  methods: { find: findAccountSchema },
});
