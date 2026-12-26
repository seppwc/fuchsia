import { readPort } from "fuchsiajs";

export const Clock = readPort<{
  now(): Date;
}>("Clock");
