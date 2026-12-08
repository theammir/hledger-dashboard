/** Exact decimal string from hledger's mantissa and decimal places. */
export function decimalString(mantissa: bigint, places: number): string {
  const negative = mantissa < 0n;
  const digits = (negative ? -mantissa : mantissa).toString().padStart(places + 1, "0");
  const whole = places === 0 ? digits : digits.slice(0, -places);
  const fraction = places === 0 ? "" : `.${digits.slice(-places)}`;
  return `${negative ? "-" : ""}${whole}${fraction}`;
}

export interface Decimal {
  mantissa: bigint;
  places: number;
}

export function multiplyDecimals(a: Decimal, b: Decimal): string {
  return decimalString(a.mantissa * b.mantissa, a.places + b.places)
    .replace(/(\.\d*?)0+$/, "$1")
    .replace(/\.$/, "");
}
