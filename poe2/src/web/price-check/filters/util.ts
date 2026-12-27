function decimalPlaces(value: number, dp: number | boolean): number {
  if (typeof dp === "number") {
    return dp;
  } else if (!dp || Math.abs(value) >= 10) {
    return 0;
  } else {
    return Math.abs(value) < 2.3 ? 2 : 1;
  }
}

export function roundRoll(value: number, dp: boolean) {
  const rounding = Math.pow(10, decimalPlaces(value, dp));
  return Math.trunc(value * rounding) / rounding;
}

// exile-appraiser: 先去掉浮點誤差再進位。上游是加 Number.EPSILON:無條件進位時,絕對值小於 2 的整數會多進 1
// (容差 0% 的「1%」上限變成 2,GitHub issue #221)
const snap = (n: number) => Number(n.toFixed(6));

export function percentRoll(
  value: number,
  p: number,
  method: Math["floor"] | Math["ceil"],
  dp: number | boolean = false,
): number {
  const res = value + (Math.abs(value) * p) / 100;
  const rounding = Math.pow(10, decimalPlaces(value, dp));
  return method(snap(res * rounding)) / rounding;
}

export function percentRollDelta(
  value: number,
  delta: number,
  p: number,
  method: Math["floor"] | Math["ceil"],
  dp = false,
): number {
  const res = value + (delta * p) / 100;
  const rounding = Math.pow(10, decimalPlaces(value, dp));
  return method(snap(res * rounding)) / rounding;
}
