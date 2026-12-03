"""CSV and print HTML projections of a stored County bundle."""

import csv
from io import StringIO

from .county_validation import AREA_FIELDS, COUNTY_ID, FORECAST_FIELDS, POLICY_FIELDS
from .exports import _html, _spreadsheet_text, _table

PIN_FIELDS = ("input_hash", "result_hash", "contract_version", "model_version", "code_ref",
              "geography_version", "geography_hash")
CSV_FIELDS = ("run_id", "run_status", "comparison_ref", "scenario_ref", "baseline_ref",
              "scope", "series", "geography_level", "geography_id", "year", "horizon_years",
              "from_year", "through_year", "covered_years", "sensitivity_factor",
              "metric_id", "status", "value", "unit", "method_id", "source_ids", "reason_codes", *PIN_FIELDS)
SERIES = {"values": "delta", "baseline_values": "baseline", "scenario_values": "scenario"}
CSV_BATCH_SIZE = 512


def _sections(comparison):
    yield {"scope": "summary"}, comparison["summary"]
    for row in comparison["annual"]:
        for field, series in SERIES.items():
            yield {"scope": "annual", "series": series, "year": row["year"]}, row[field]
    for year, areas in comparison["spatial"].items():
        for level in AREA_FIELDS:
            if level == "districts":
                entries = areas[level].items()
                name = "district"
            elif level == "villages":
                entries = areas[level].items()
                name = "village"
            else:
                entries = [(COUNTY_ID if level == "county" else level, areas[level])]
                name = level
            for code, measures in entries:
                yield {"scope": "spatial", "series": "delta", "year": year,
                       "geography_level": name, "geography_id": code}, measures
    for horizon in comparison["horizons"]:
        yield {"scope": "horizon", "series": "delta", "horizon_years": horizon["years"],
               **{key: horizon[key] for key in ("from_year", "through_year", "covered_years")}}, horizon["values"]
    for sensitivity in comparison["reconciliation"].get("sensitivity", []):
        yield {"scope": "sensitivity", "sensitivity_factor": sensitivity["factor"]}, sensitivity["summary"]


def _lineage(measure, section, comparison_ref, baseline_ref, sources):
    if "source_ids" in measure:
        return measure["source_ids"]
    series = section.get("series")
    if series == "baseline":
        return sources[baseline_ref]
    if series == "scenario":
        return sources[comparison_ref]
    return sorted(set(sources[baseline_ref]) | set(sources[comparison_ref]))


def csv_export(bundle, metrics):
    """Yield a long table in bounded batches, with unmodified decimal strings."""
    output = StringIO(newline="")
    writer = csv.DictWriter(output, fieldnames=CSV_FIELDS)
    writer.writeheader()
    manifest = bundle["manifest"]
    baseline = bundle["baseline_ref"]
    sources = {row["scenario_ref"]: row["source_ids"] for row in bundle["scenarios"]}
    common = {key: _spreadsheet_text(manifest[key]) for key in PIN_FIELDS}
    common.update(run_id=bundle["run_id"], run_status=bundle["status"], baseline_ref=baseline)
    count = 0
    for comparison in bundle["comparisons"]:
        ref = comparison["scenario_ref"]
        for section, measures in _sections(comparison):
            context = {"geography_level": "county", "geography_id": COUNTY_ID, **section}
            context = {key: _spreadsheet_text(value) for key, value in context.items()}
            for metric_id, measure in measures.items():
                metric = metrics[metric_id]
                lineage = _lineage(measure, section, ref, baseline, sources)
                writer.writerow(dict(
                    common, **context, comparison_ref=ref,
                    scenario_ref=baseline if section.get("series") == "baseline" else ref,
                    metric_id=metric_id, status=measure["status"], value=measure["value"],
                    unit=_spreadsheet_text(metric["unit"]), method_id=_spreadsheet_text(metric["method_id"]),
                    source_ids=_spreadsheet_text(lineage), reason_codes=_spreadsheet_text(measure["reason_codes"]),
                ))
                count += 1
                if count % CSV_BATCH_SIZE == 0:
                    yield output.getvalue()
                    output.seek(0)
                    output.truncate()
    if output.tell():
        yield output.getvalue()


def _metric_cells(measures, metrics):
    for metric_id, point in measures.items():
        yield (metric_id, point["value"], metrics[metric_id]["unit"], point["status"],
               ", ".join(point["reason_codes"]))


def html_export(bundle, metrics):
    manifest = bundle["manifest"]
    labels = {row["scenario_ref"]: row["label"] for row in bundle["scenarios"]}
    headings = ("Metrik", "Nilai", "Unit", "Status", "Alasan")
    body = [
        "<h1>Perbandingan investasi Kabupaten Kendal</h1>",
        f"<p>Run <strong>{_html(bundle['run_id'])}</strong> · {_html(bundle['status'])}</p>",
        "<h2>Jejak perhitungan</h2>",
        _table(("Bidang", "Nilai"), ((key, manifest[key]) for key in PIN_FIELDS)),
        "<h2>Sumber</h2>",
        _table(("ID", "Judul", "Kelas", "Status verifikasi", "Tanggal", "Lisensi", "Lokasi"), (
            (source["source_id"], source["title"], source["evidence_class"], source["verification_status"],
             source["date"], source["license"], source["uri"]) for source in manifest["sources"])),
        "<h2>Skenario</h2>",
        _table(("Versi", "Nama", "Kalender proyek", "Mulai operasi", "Umur aktif", "Basis harga"), (
            (row["scenario_ref"], row["label"], f'{row["start_year"]}–{row["end_year"]}', row["operation_year"],
             row["life_years"], f'{row["currency"]} riil {row["real_base_year"]}') for row in bundle["scenarios"])),
    ]
    for comparison in bundle["comparisons"]:
        ref = comparison["scenario_ref"]
        forecast = comparison["forecast"]
        body.extend([
            f"<section><h2>{_html(labels[ref])}</h2>",
            f'<p>{_html(ref)} terhadap {_html(bundle["baseline_ref"])}</p>',
            "<h3>Ringkasan kelayakan</h3>",
            _table(headings, _metric_cells(comparison["summary"], metrics)),
            "<h3>Proyeksi horizon</h3>",
            _table(("Horizon", "Awal", "Akhir", "Tahun tercakup", *headings), (
                (row["years"], row["from_year"], row["through_year"], row["covered_years"], *cells)
                for row in comparison["horizons"] for cells in _metric_cells(row["values"], metrics))),
            "<h3>Sensitivitas</h3>",
            _table(("Faktor", *headings), (
                (row["label"], *cells) for row in comparison["reconciliation"].get("sensitivity", [])
                for cells in _metric_cells(row["summary"], metrics))),
            "<h3>Kondisi dan pemantauan</h3>",
            _table(("Dimensi", "Status", "Alasan", "Kondisi", "Penanggung jawab", "Pemantauan"), (
                tuple(row[key] for key in POLICY_FIELDS) for row in comparison["policy"])),
            "<h3>Metode proyeksi</h3>",
            _table(("Status", "Metode", "Alasan", "Pengali bawah", "Pengali atas"), [
                tuple(forecast[key] for key in FORECAST_FIELDS)]),
            '<details><summary>Seri tahunan · delta</summary>',
            _table(("Tahun", *headings), (
                (row["year"], *cells) for row in comparison["annual"]
                for cells in _metric_cells(row["values"], metrics))),
            "</details></section>",
        ])
    return """<!doctype html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Perbandingan investasi Kabupaten Kendal</title>
<style>
body{font-family:system-ui,sans-serif;margin:2rem auto;max-width:76rem;padding:0 1rem;color:#172c2d}
table{width:100%;border-collapse:collapse;margin-bottom:1rem}
th,td{border:1px solid #a4b0ae;padding:.4rem;text-align:left;overflow-wrap:anywhere}
th{background:#e8efee}
@media print{body{margin:0;padding:0;font-size:9pt}section{break-before:page}
th,td{padding:.2rem}tr{break-inside:avoid}thead{display:table-header-group}h2,h3{break-after:avoid}}
</style></head><body>""" + "".join(body) + "</body></html>"
