import assert from "node:assert/strict";
import test from "node:test";
import { compareValues, laborScenario, macroProjection, moneyScenario } from "../../web/app/atlas/kalkulator-makro/model.ts";

test("produces independent real and nominal paths and labels the implicit deflator", () => {
  const [first, second] = macroProjection({ year: 2025, pdrb_real_idr_billion: 100, pdrb_nominal_idr_billion: 150 }, 10, 0, 2, 2);
  assert.ok(Math.abs(first.realBaseline - 110) < 1e-9);
  assert.equal(first.realScenario, 100);
  assert.equal(first.nominalScenario, 153);
  assert.ok(Math.abs(second.realDifference + 21) < 1e-9);
  assert.equal(first.deflator, 153);
});

test("employment reflects changes in jobs and labor force separately, with explicit bounds", () => {
  assert.deepEqual(laborScenario(90, 100, 2, 5), { employed: 92, laborForce: 105, unemployed: 13, rate: 13 / 105 * 100 });
  assert.equal(laborScenario(90, 100, 11, 0), null);
  assert.equal(laborScenario(90, 100, -90, -100), null);
});

test("compares series without a percent change at zero and applies one-period monetary calculations", () => {
  assert.deepEqual(compareValues(0, 10), { difference: 10, percent: null });
  assert.deepEqual(compareValues(10, 7.5), { difference: -2.5, percent: -25 });
  const result = moneyScenario(110, 10, 21, 20_000);
  assert.equal(Math.round(result.purchasingPower), 100);
  assert.equal(Math.round(result.realRate), 10);
  assert.equal(result.usdMillion, 5.5);
});
