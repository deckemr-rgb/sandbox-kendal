import portPreset from "../../../../../contracts/kendal/port-portfolio-ph1.json";
import type { ProjectSnapshot } from "../project-calculation";
import type { Facility, Location, Project } from "./contract";

export const portPresentationBasis = "Proyeksi presentasi pelabuhan tahap pertama";
export const portfolioRoute = "/atlas/simulasi/portofolio";
export const pendingKey = "kendal:portfolio:selection:v1";
export const draftKey = "kendal:portfolio:draft:v1";

export function buildScenarioDraft(id: string, name: string, location: Location, snapshot: ProjectSnapshot, year: number, basis: string) {
  const years = snapshot.years.map(row => row.year);
  if (!years.includes(year)) throw new Error("Pilih tahun hasil simulasi yang tersedia.");
  const project: Project = {
    id: "sim-" + id, name, location, kind: "Skenario simulasi",
    start_year: Math.min(...years), end_year: Math.max(...years),
    source: snapshot.name,
    simulation: {
      run_id: snapshot.runId, snapshot_id: snapshot.snapshotId, basis, selected_year: year,
      price_base_year: snapshot.priceBaseYear, assumptions: snapshot.scenarioInput,
      annual_delta: Object.fromEntries(snapshot.years.map(row =>
        [row.year, row.macro.find(metric => metric.id === "pdrbDelta")?.value ?? null])),
    },
  };
  const facilities: Facility[] = [];
  if (project.id === portPreset.project.id && basis === portPresentationBasis) {
    const selection = {...project.simulation!, valuation:"portfolio_inputs" as const};
    // Preserve the original run and its missing values while evaluating the documented portfolio assumptions.
    return {project:{...project,...portPreset.project, start_year:project.start_year, end_year:project.end_year,
      name, location:portPreset.project.location, simulation:selection}, facilities:portPreset.facilities};
  }
  return {project, facilities};
}

export function openScenarioDraft(id: string, name: string, location: Location, snapshot: ProjectSnapshot, year: number, basis: string) {
  sessionStorage.setItem(pendingKey, JSON.stringify(buildScenarioDraft(id, name, location, snapshot, year, basis)));
  window.location.assign(portfolioRoute);
}
