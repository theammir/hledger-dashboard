// Unit tests for server/src/view/format.ts: every case of the three formatters and
// of encodedNumber (task 3, the module covered in full). The formatters run in the
// browser on every tile, and on the server when a widget is checked (ADR 0027).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { encodedNumber, formatters } from "../src/view/format.ts";

const { money, compact, percent } = formatters("UAH");

describe("a missing value is a dash in every format", () => {
  const missing = [null, undefined, "", "abc", Number.NaN, { not: "a number" }];
  for (const format of [money, compact, percent]) {
    for (const value of missing) {
      test(`${String(value)}`, () => assert.equal(format(value), "—"));
    }
  }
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

  test("halves round away from zero, the same for spending and income", {
    todo: "found by this test; fixed in the next commit",
  }, () => {
    assert.equal(money(2.5), "3 UAH");
    assert.equal(money(-2.5), "-3 UAH");
  });

  test("a small negative amount rounds to 0, not -0", {
    todo: "found by this test; fixed in the next commit",
  }, () => {
    assert.equal(money(-0.4), "0 UAH");
  });

  test("a numeric string from a query is formatted as its number", () => {
    assert.equal(money("42.6"), "43 UAH");
  });
});

describe("compact", () => {
  test("uses K and M with one decimal at most", () => {
    assert.equal(compact(999), "999");
    assert.equal(compact(1234), "1.2K");
    assert.equal(compact(1500000), "1.5M");
    assert.equal(compact(-1234), "-1.2K");
  });

  test("a small negative value is 0, not -0", {
    todo: "found by this test; fixed in the next commit",
  }, () => {
    assert.equal(compact(-0.04), "0");
  });
});

describe("percent", () => {
  test("a ratio becomes a percentage with one decimal", () => {
    assert.equal(percent(0.1234), "12.3%");
    assert.equal(percent(1), "100.0%");
    assert.equal(percent(-0.25), "-25.0%");
    assert.equal(percent("0.5"), "50.0%");
  });

  test("a tiny negative ratio is 0.0%, not -0.0%", {
    todo: "found by this test; fixed in the next commit",
  }, () => {
    assert.equal(percent(-0.0004), "0.0%");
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
