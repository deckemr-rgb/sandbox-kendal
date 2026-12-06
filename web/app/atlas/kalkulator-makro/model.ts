export type PdrbYear = {
  year: number;
  pdrb_real_idr_billion: number;
  pdrb_nominal_idr_billion: number;
  status?: string;
};

export function compareValues(base: number, target: number) {
  const difference = target - base;
  return { difference, percent: base > 0 ? difference / base * 100 : null };
}

export function implicitDeflator(row: PdrbYear) {
  return row.pdrb_real_idr_billion > 0 ? row.pdrb_nominal_idr_billion / row.pdrb_real_idr_billion * 100 : null;
}

export function pdrbStatus(status?: string) {
  return status === "very_provisional" ? "sangat sementara" : status === "provisional" ? "sementara" : "resmi";
}

export function macroProjection(anchor: PdrbYear, baseGrowth: number, scenarioGrowth: number, deflatorGrowth: number, years: number) {
  const rows = [];
  for (let step = 1; step <= years; step++) {
    const realBaseline = anchor.pdrb_real_idr_billion * (1 + baseGrowth / 100) ** step;
    const realScenario = anchor.pdrb_real_idr_billion * (1 + scenarioGrowth / 100) ** step;
    const nominalScenario = anchor.pdrb_nominal_idr_billion * ((1 + scenarioGrowth / 100) * (1 + deflatorGrowth / 100)) ** step;
    rows.push({ year: anchor.year + step, realBaseline, realScenario, realDifference: realScenario - realBaseline,
      nominalScenario, deflator: nominalScenario / realScenario * 100 });
  }
  return rows;
}

export function laborScenario(employedBase: number, forceBase: number, employmentDelta: number, forceDelta: number) {
  const employed = employedBase + employmentDelta;
  const laborForce = forceBase + forceDelta;
  if (!Number.isSafeInteger(employed) || !Number.isSafeInteger(laborForce) || employed < 0 || laborForce <= 0 || employed > laborForce) return null;
  const unemployed = laborForce - employed;
  return { employed, laborForce, unemployed, rate: unemployed / laborForce * 100 };
}

export function moneyScenario(amountBillion: number, inflation: number, rate: number, rateIdrPerUsd: number) {
  return { purchasingPower: amountBillion / (1 + inflation / 100),
    realRate: ((1 + rate / 100) / (1 + inflation / 100) - 1) * 100,
    usdMillion: amountBillion * 1000 / rateIdrPerUsd };
}
