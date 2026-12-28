export interface Duration {
  readonly days?: number;
  readonly hours?: number;
  readonly minutes?: number;
  readonly seconds?: number;
}

const MS_PER_UNIT: Readonly<Record<keyof Duration, number>> = {
  days: 86_400_000,
  hours: 3_600_000,
  minutes: 60_000,
  seconds: 1_000,
};

export function toMilliseconds(duration: Duration): number {
  return Object.entries(MS_PER_UNIT).reduce(
    (total, [unit, ms]) => total + (duration[unit as keyof Duration] ?? 0) * ms,
    0,
  );
}
