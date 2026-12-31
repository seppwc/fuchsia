import { adapter } from "onaceajs";
import { Clock } from "../ports/clock.ts";

export const systemClock = adapter(Clock, { now: () => new Date() });
