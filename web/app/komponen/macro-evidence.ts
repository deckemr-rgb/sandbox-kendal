import { portEvidenceSources } from "../atlas/simulasi/port-presentation";
import type { SourceArtifact } from "./SourceEvidence";

export type MacroSource = {
  id: string;
  title: string;
  publisher: string;
  url?: string | null;
  observation_period?: string;
  coverage?: string;
};

export const geographyArtifact: SourceArtifact = {
  title: "Indeks geografi Kabupaten Kendal",
  publisher: "Badan Informasi Geospasial dan Atlas Kendal",
  locator: "Kode batas administrasi kecamatan, desa, dan kelurahan pada snapshot geografi Sandbox Kendal.",
};

export function macroSource(sources: readonly MacroSource[] | undefined, id: string, fallback: SourceArtifact): SourceArtifact {
  const source = sources?.find(item => item.id === id);
  return source ? {
    title: source.title, href: source.url ?? fallback.href, publisher: source.publisher,
    period: source.observation_period ?? fallback.period, locator: source.coverage ?? fallback.locator,
  } : fallback;
}

export function pdrbSource(sources?: readonly MacroSource[]) {
  return macroSource(sources, "bps-kda-pdrb", portEvidenceSources.pdrb);
}

export function labourSource(sources?: readonly MacroSource[]) {
  return macroSource(sources, "bps-sakernas-kendal-2025", portEvidenceSources.labour);
}

type PhaseInput = {year: number; evidence_note?: string | null};
type SourceResult = {
  scenario_origin: string;
  sources?: readonly MacroSource[];
  input: {construction?: readonly PhaseInput[]; operation?: readonly PhaseInput[]};
};

export function phaseArtifacts(result: SourceResult, year: number, phase: "construction" | "operation" | "both" = "both"): SourceArtifact[] {
  const construction = result.input.construction?.find(item => item.year === year)?.evidence_note;
  const operation = result.input.operation?.find(item => item.year === year)?.evidence_note;
  const artifacts: SourceArtifact[] = [];
  if (phase !== "operation" && construction?.startsWith("CAPEX rencana FS F2 §4")) {
    artifacts.push(portEvidenceSources.capex, portEvidenceSources.escalation, pdrbSource(result.sources));
  }
  if (phase !== "construction" && operation?.startsWith("Keluaran kotor dari volume × tarif model FS F3")) {
    artifacts.push(portEvidenceSources.operation, portEvidenceSources.escalation, pdrbSource(result.sources));
  }
  if (result.scenario_origin === "built_in_example") {
    const source = result.sources?.find(item => item.id.startsWith("fs-"));
    if (source) artifacts.push(macroSource(result.sources, source.id, portEvidenceSources.operation));
  }
  return uniqueArtifacts(artifacts);
}

export function uniqueArtifacts(artifacts: readonly SourceArtifact[]) {
  return [...new Map(artifacts.map(artifact => [artifact.title, artifact])).values()];
}
