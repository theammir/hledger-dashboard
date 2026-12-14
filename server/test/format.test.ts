// Unit tests for server/src/view/format.ts: every case of the three formatters and
// of encodedNumber (task 3, the module covered in full). The formatters run in the
// browser on every tile, and on the server when a widget is checked (ADR 0027).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { encodedNumber, formatters } from "../src/view/format.ts";

const { money, compact, percent } = formatters("UAH");

const FORMATS = { money, compact, percent };

/**
 * Values across every magnitude the tiles show, from a fixed seed so a failure
 * repeats: tiny ratios, cents, halves, thousands, millions.
 */
function sampleValues(count = 400): number[] {
  let seed = 7;
  const next = () => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return seed / 2 ** 31;
  };
  const values = [0.5, 1.5, 2.5, 0.05, 0.15, 0.0005, 0.0015, 999.5, 1249.5, 1_250_000];
  for (let i = 0; i < count; i++) values.push(next() * 10 ** Math.floor(next() * 13 - 4));
  return values;
}

describe("anything that is not a finite number is a dash in every format", () => {
  const missing = [
    null,
    undefined,
    "",
    " ",
    "\t",
    "abc",
    "12 UAH",
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    "Infinity",
    true,
    false,
    [],
    [5],
    {},
    { not: "a number" },
    new Date(0),
    Symbol("x"),
  ];
  for (const [name, format] of Object.entries(FORMATS)) {
    test(name, () => {
      for (const value of missing) assert.equal(format(value), "—", String(value));
    });
  }

  test("a number, a bigint or a numeric string is formatted", () => {
    assert.equal(money(42.6), "43 UAH");
    assert.equal(money(42n), "42 UAH");
    assert.equal(money(" 42.6 "), "43 UAH");
    assert.equal(percent("0.5"), "50.0%");
  });
});

describe("money", () => {
  test("rounds to whole units, groups thousands, and names the currency", () => {
    assert.equal(money(1234567.4), "1,234,567 UAH");
    assert.equal(money(0), "0 UAH");
    assert.equal(money(-1500), "-1,500 UAH");
  });

  test("the currency is the one the formatters were made for", () => {
    assert.equal(formatters("USD").money(7), "7 USD");
  });
});

describe("compact", () => {
  test("uses K and M with one decimal at most", () => {
    assert.equal(compact(999), "999");
    assert.equal(compact(1234), "1.2K");
    assert.equal(compact(1500000), "1.5M");
  });
});

describe("percent", () => {
  test("a ratio becomes a percentage with one decimal", () => {
    assert.equal(percent(0.1234), "12.3%");
    assert.equal(percent(1), "100.0%");
  });
});

// Rules that hold for every value, checked over sampleValues() rather than the one
// value of the bug each was found with (-0.4 showed "-0 UAH", -2.5 rounded to -2).
describe("for every value, in every format", () => {
  for (const [name, format] of Object.entries(FORMATS)) {
    test(`${name}: a negative value is its positive value with a minus, unless it shows as zero`, () => {
      for (const x of sampleValues()) {
        const positive = format(x);
        const zero = !/[1-9]/.test(positive);
        assert.equal(format(-x), zero ? positive : `-${positive}`, `${name}(${-x})`);
      }
    });

    test(`${name}: no value shows a minus before a zero`, () => {
      for (const x of [0, -0, ...sampleValues()]) {
        const shown = format(-x);
        const negativeZero = shown.startsWith("-") && !/[1-9]/.test(shown);
        assert.equal(negativeZero, false, `${name}(${-x}) is ${shown}`);
      }
    });

    test(`${name}: a numeric string shows as its number`, () => {
      for (const x of sampleValues(50)) assert.equal(format(String(-x)), format(-x));
    });
  }

  test("money: halves round away from zero", () => {
    for (let whole = 0; whole < 50; whole++) {
      assert.equal(money(whole + 0.5), `${whole + 1} UAH`);
      assert.equal(money(-(whole + 0.5)), `-${whole + 1} UAH`);
    }
  });
});

describe("encodedNumber", () => {
  test("a value that is not ECharts' callback params is returned as it is", () => {
    for (const value of [5, "5", null, undefined, 0, { value: 3 }, { encode: { x: [0] } }]) {
      assert.equal(encodedNumber(value), value);
    }
  });

  test("params whose value is not a row return that value", () => {
    assert.equal(encodedNumber({ value: 9, encode: { y: [0] } }), 9);
    assert.equal(encodedNumber({ value: null, encode: { y: [0] } }), null);
  });

  test("the first encoded number of value, x and y is used, in that order", () => {
    const row = ["Food", 7, 11];
    assert.equal(encodedNumber({ value: row, encode: { value: [2], x: [1] } }), 11);
    assert.equal(encodedNumber({ value: row, encode: { x: [1], y: [0] } }), 7);
    assert.equal(encodedNumber({ value: row, encode: { x: [0], y: [2] } }), 11);
  });

  test("an encoded dimension that holds no number is skipped", () => {
    assert.equal(encodedNumber({ value: ["Food", "n/a"], encode: { x: [0], y: [1] } }), undefined);
  });

  test("params with no value, x or y in encode have no number", () => {
    assert.equal(encodedNumber({ value: [1, 2], encode: { itemName: [0] } }), undefined);
    assert.equal(encodedNumber({ value: [1, 2], encode: { x: [] } }), undefined);
  });

  test("an object row is read by dimensionNames", () => {
    const value = { amount: 12, leaf: "Food" };
    const params = { value, encode: { x: [1] }, dimensionNames: ["leaf", "amount"] };
    assert.equal(encodedNumber(params), 12);
  });

  test("without dimensionNames (a pie) an object row is read by its key order", () => {
    const value = { leaf: "Food", amount: 12 };
    assert.equal(encodedNumber({ value, encode: { value: [1] } }), 12);
    assert.equal(encodedNumber({ value, encode: { value: [1] }, dimensionNames: [] }), 12);
  });

  test("a dimension beyond the row has no number", () => {
    assert.equal(encodedNumber({ value: { amount: 12 }, encode: { value: [5] } }), undefined);
  });

  test("the formatters read the encoded number of a label's params", () => {
    const params = { value: { leaf: "Food", amount: 0.5 }, encode: { value: [1] } };
    assert.equal(money(params), "1 UAH");
    assert.equal(compact(params), "0.5");
    assert.equal(percent(params), "50.0%");
    assert.equal(money({ value: ["Food"], encode: { value: [0] } }), "—");
  });
});
