/** Compares two objects in its own way, or returns `undefined` to compare their fields. */
export type ObjectComparison = (left: object, right: object) => boolean | undefined;

/** Whether two pieces of data have the same content, also in nested objects, arrays, and dates. */
export function isDeepEqual(
  left: unknown,
  right: unknown,
  compareObjects?: ObjectComparison,
): boolean {
  if (Object.is(left, right)) {
    return true;
  }

  if (typeof left !== typeof right || left === null || right === null) {
    return false;
  }

  if (left instanceof Date && right instanceof Date) {
    return left.getTime() === right.getTime();
  }

  if (left instanceof RegExp && right instanceof RegExp) {
    return left.source === right.source && left.flags === right.flags;
  }

  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
      return false;
    }
    return left.every((item, index) => isDeepEqual(item, right[index], compareObjects));
  }

  if (typeof left === "object" && typeof right === "object") {
    const compared = compareObjects?.(left, right);
    if (compared !== undefined) {
      return compared;
    }

    const leftRecord = left as Record<string, unknown>;
    const rightRecord = right as Record<string, unknown>;
    const leftKeys = Object.keys(leftRecord);
    const rightKeys = Object.keys(rightRecord);

    if (leftKeys.length !== rightKeys.length) {
      return false;
    }

    for (const key of leftKeys) {
      if (!Object.prototype.hasOwnProperty.call(rightRecord, key)) {
        return false;
      }
      if (!isDeepEqual(leftRecord[key], rightRecord[key], compareObjects)) {
        return false;
      }
    }

    return true;
  }

  return false;
}
