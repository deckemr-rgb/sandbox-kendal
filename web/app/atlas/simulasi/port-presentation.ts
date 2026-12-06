import calibration from "../../../../contracts/kendal/port-calibration-v1.json";
import county from "../../../../contracts/kendal/macro-2026-11-30.json";
import geography from "../../../../contracts/county/geography-index.json";
import { indirectInput, type IndirectDraft } from "../../komponen/IndirectInputs";
import { microInput, type MicroDraft } from "./micro";

export const portPresentationName = "Pelabuhan Kendal · skenario presentasi PH1";

// FS F2 §4, F3 §§1,4 and keluaran/hasil.json, tahap Aktivasi (id 1).
export const portPhaseOne = {
  construction: [{ year: 2027, capex: 124 }, { year: 2028, capex: 186 }],
  operation: [{ year: 2029, tonnes: 99_912 }, { year: 2030, tonnes: 183_172 },
    { year: 2031, tonnes: 249_780 }, { year: 2032, tonnes: 299_736 }, { year: 2033, tonnes: 333_040 }],
  operatorTariff: 28_000,
  operatorTariffRange: [18_000, 38_000],
  berthCapacity: 750_000,
  fixedOpex: 10,
  variableOpex: 8_000,
  maintenance: 12,
  publicFundingShare: 0.8,
  fsPriceEscalation: 0.025,
} as const;

export const portPresentationAssumptions = {
  constructionLocalShare: 0.4,
  operationLocalInputShare: 0.5,
  alternativeConstructionLocalShare: 0.25,
  displacedOperationShare: 0.1,
  smePurchaseShare: 0.5,
  supplierWageShare: 0.5,
  householdLocalSpendShare: 0.6,
  allocatedShare: 0.5,
} as const;

export const portPresentationAllocationNote = "Empat desa contoh berada di sekitar tapak di Kaliwungu dan Brangsong. Sebagian arus pemasok dibobot dengan jumlah industri kecil Dinas 2019 per kecamatan, lalu dengan penduduk desa Atlas–Dukcapil 2024. Bobot rumah tangga memakai penduduk desa 2024. Sebanyak 50% dari masing-masing arus tetap belum teralokasi.";

const constructionSector = county.baseline.sectors.find(({ title }) => title === "Konstruksi")!;
const operationSector = county.baseline.sectors.find(({ title }) => title === "Transportasi dan pergudangan")!;
const construction2025 = constructionSector.history.at(-1)!;
const operation2025 = operationSector.history.at(-1)!;
const county2025 = county.baseline.history.at(-1)!;
const constructionLabor = county.employment.by_sector.find(({ sector_id }) => sector_id === constructionSector.id)!;
const implicitIndex = (row: typeof construction2025) => row.pdrb_nominal_idr_billion / row.pdrb_real_idr_billion;
const constructionPriceIndex2026 = implicitIndex(construction2025) * (1 + portPhaseOne.fsPriceEscalation);
const operationPriceIndex2026 = implicitIndex(operation2025) * (1 + portPhaseOne.fsPriceEscalation);
const realWagePerYear = calibration.context.formal_net_monthly_wage_2025_idr / implicitIndex(county2025) * 12 / 1e9;
const constructionStaffPerBillion = constructionLabor.worked_35_plus / construction2025.pdrb_real_idr_billion;
const projectWageShare = constructionStaffPerBillion * realWagePerYear;

export const portPresentationBenchmarks = {
  source: {
    county: county.sources.find(({ id }) => id === "bps-kda-pdrb")!,
    io: calibration.sources.find(({ id }) => id === "bps-io-jateng-2016")!,
    industries: calibration.sources.find(({ id }) => id === "dinas-small-industry-2019")!,
    population: calibration.sources.find(({ id }) => id === "dkb-2024")!,
    wage: calibration.sources.find(({ id }) => id === "bps-wage-2025")!,
    sme: calibration.sources.find(({ id }) => id === "dinas-umkm-rkpd")!,
  },
  county2025, construction2025, operation2025, constructionLabor,
  employment2025: county.employment,
  benchmarks: calibration.benchmarks,
  context: calibration.context,
  constructionPriceIndex2026, operationPriceIndex2026, constructionStaffPerBillion, realWagePerYear, projectWageShare,
};

const localityIds = ["33.24.08.2014", "33.24.08.2015", "33.24.09.2009", "33.24.09.2010"] as const;
const districts = ["33.24.08", "33.24.09"] as const;
const localityData = localityIds.map(id => {
  const village = geography.desa.find(row => row.id === id)!;
  const district = districts.find(districtId => village.districtId === districtId)!;
  return { id, name: village.nama, district, districtName: geography.kecamatan.find(row => row.id === district)!.nama,
    population: calibration.references.population_villages[id], industries: calibration.references.small_industries[district] };
});
const totalPopulation = localityData.reduce((sum, row) => sum + row.population, 0);
const totalIndustries = districts.reduce((sum, id) => sum + calibration.references.small_industries[id], 0);

export const portPresentationLocalities = localityData.map(row => {
  const districtPopulation = localityData.filter(village => village.district === row.district)
    .reduce((sum, village) => sum + village.population, 0);
  const { allocatedShare } = portPresentationAssumptions;
  return { ...row,
    supplierShare: allocatedShare * (row.industries / totalIndustries) * (row.population / districtPopulation),
    householdShare: allocatedShare * row.population / totalPopulation };
});

const trim = (value: number) => Number(value.toFixed(6));
export const portPercentDraft = (fraction: number) => String(trim(fraction * 100));
const fractionalInput = (fraction: number) => Number(portPercentDraft(fraction)) / 100;

export function buildPortPresentation() {
  const assumptions = portPresentationAssumptions;
  const { construction: constructionIo, operation: operationIo } = calibration.benchmarks;
  const construction = portPhaseOne.construction.map(({ year, capex }) => {
    const spend = trim(capex / constructionPriceIndex2026);
    const local = fractionalInput(assumptions.constructionLocalShare);
    const va = fractionalInput(constructionIo.direct_va_share);
    return { year, spend_real_idr_billion: spend, local_share: local, value_added_share: va,
      direct_fte_years: trim(spend * local * va * constructionStaffPerBillion),
      evidence_note: "FS F2 §4, jadwal CAPEX PH1 40/60. Nilai tambah I-O I-31 dan intensitas pekerja Sakernas 2025." };
  });
  const tariffReal = trim(portPhaseOne.operatorTariff / operationPriceIndex2026);
  const operationYears = portPhaseOne.operation.map(({ year, tonnes }) => {
    const output = tonnes * tariffReal / 1e9;
    const inputs = trim(output * (1 - operationIo.direct_va_share));
    const grossValueAdded = output - inputs;
    const wages = trim(grossValueAdded * projectWageShare);
    return { year, tonnes, output, inputs, grossValueAdded, wages, jobs: trim(wages / realWagePerYear) };
  });
  const [opening, ...rampUp] = operationYears;
  const operation = rampUp.map(row => {
    // The annual model splits output into local VA, local intermediate inputs and input leakage.
    const localOutput = row.grossValueAdded + row.inputs * assumptions.operationLocalInputShare;
    return { year: row.year, spend_real_idr_billion: trim(row.output),
      local_share: fractionalInput(localOutput / row.output), value_added_share: fractionalInput(row.grossValueAdded / localOutput),
      direct_fte: row.jobs, evidence_note: "Keluaran volume × tarif F3. I-O I-39 membagi NTB dan input antara. FTE berdasar proksi anggaran upah." };
  });
  const zero = { volume_units: "0", unit_price_real_idr: "0", inputs_real_idr_billion: "0", wages_real_idr_billion: "0",
    local_input_share: "0", direct_fte: "0", user_unit_price_real_idr: "0" };
  const micro: MicroDraft = { year: String(opening.year), unit: "ton",
    evidence: "FS F3 §§1,4: volume dan tarif PH1. Struktur biaya I-O Jateng 2016. Tanpa PH1: belum ada layanan baru.",
    without: zero,
    with_scenario: { volume_units: String(opening.tonnes), unit_price_real_idr: String(tariffReal),
      inputs_real_idr_billion: String(opening.inputs), wages_real_idr_billion: String(opening.wages),
      local_input_share: portPercentDraft(assumptions.operationLocalInputShare), direct_fte: String(opening.jobs),
      user_unit_price_real_idr: String(tariffReal) } };
  const indirect: IndirectDraft = {
    sme_share: portPercentDraft(assumptions.smePurchaseShare),
    supplier_va_share: portPercentDraft(constructionIo.supplier_va_share),
    supplier_wage_share: portPercentDraft(assumptions.supplierWageShare),
    project_wage_share: portPercentDraft(projectWageShare),
    household_local_spend_share: portPercentDraft(assumptions.householdLocalSpendShare),
    note: "Proksi I-O Jateng, industri kecil 2019 dan penduduk Atlas 2024. Pangsa UMKM, upah pemasok dan belanja berupa asumsi.",
    recipients: portPresentationLocalities.map(row => ({ id: row.id, supplier: portPercentDraft(row.supplierShare),
      household: portPercentDraft(row.householdShare) })),
  };
  const emptyCounter = { displaced_pdrb_real_idr_billion: 0, alternative_pdrb_real_idr_billion: 0,
    displaced_operation_fte: 0, alternative_operation_fte: 0, alternative_construction_fte_years: 0 };
  const counterfactual = [
    ...construction.map(row => {
      const alternativeValueAdded = row.spend_real_idr_billion * portPhaseOne.publicFundingShare *
        assumptions.alternativeConstructionLocalShare * constructionIo.direct_va_share;
      return { ...emptyCounter, year: row.year, alternative_pdrb_real_idr_billion: trim(alternativeValueAdded),
        alternative_construction_fte_years: trim(alternativeValueAdded * constructionStaffPerBillion) };
    }),
    ...operationYears.map(row => ({ ...emptyCounter, year: row.year,
      displaced_pdrb_real_idr_billion: trim(row.grossValueAdded * assumptions.displacedOperationShare),
      displaced_operation_fte: trim(row.jobs * assumptions.displacedOperationShare) })),
  ];
  const endYear = operationYears.at(-1)!.year;
  const payload = { growth_scenario: "base", project_type: "pelabuhan", scenario_kind: "project",
    scenario_name: portPresentationName, sector_id: operationSector.id, end_year: endYear, construction, operation,
    counterfactual, micro: microInput(micro), indirect: indirectInput(indirect), calibration_profile: calibration.id };
  return { payload, construction, operation, micro, indirect, counterfactual, endYear, operationYears, tariffReal };
}
