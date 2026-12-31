import { readPort } from "onaceajs";

export const Clock = readPort<{
  now(): Date;
}>("Clock");
