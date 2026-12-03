"""CSV and print HTML projections of the persisted, authorized v1 bundle."""

import csv
from html import escape
from io import StringIO

from kendal.contract import canonical_json

IDENTITY = ("scenario_version_id", "metric_id", "geography_id", "year", "period", "phase_id",
            "beneficiary_group_id", "value", "unit", "price_basis", "status", "method_id",
            "interval", "source_ids", "assumption_ids", "reason_codes")
RUN = ("run_id", "baseline_ref", "snapshot_id", "manifest_hash", "fixture_hash", "input_hash",
       "inputs_hash", "seed", "code_ref", "method_version", "model_versions", "attempt", "retry_of")


def _cell(value):
    if value is None:
        return ""
    if isinstance(value, (dict, list)):
        return canonical_json(value)
    return str(value)


def _spreadsheet_text(value):
    text = _cell(value)
    if text.lstrip().startswith(("=", "+", "-", "@")) or text.startswith(("\r", "\n", "\t")):
        return "'" + text
    return text


def csv_export(bundle):
    output = StringIO(newline="")
    fields = (*IDENTITY, *RUN, "bundle_status", "scenario_ref", "scenario_label", "source_attribution")
    writer = csv.DictWriter(output, fieldnames=fields)
    writer.writeheader()
    prov = bundle["provenance"]
    labels = {row["scenario_version_id"]: row["label"] for row in bundle["scenarios"]}
    sources = {row["source_id"]: row for row in prov["sources"]}
    run = {name: _spreadsheet_text(prov.get(name, bundle.get(name))) for name in RUN}
    attribution = {}

    for comparison in bundle["comparisons"]:
        case = comparison["scenario_ref"]
        for point in comparison["decision_metrics"] + comparison["series"]:
            lineage = tuple(point["source_ids"])
            if lineage not in attribution:
                attribution[lineage] = _cell([sources[source_id] for source_id in lineage])
            row = {key: _spreadsheet_text(point.get(key)) for key in IDENTITY}
            writer.writerow(dict(row, **run, value=_cell(point["value"]), bundle_status=bundle["status"],
                                 scenario_ref=case, scenario_label=_spreadsheet_text(labels[case]),
                                 source_attribution=attribution[lineage]))
    return output.getvalue()


def _html(value):
    return escape(_cell(value), quote=True)


def _table(headings, rows):
    header = "".join(f"<th scope=\"col\">{_html(label)}</th>" for label in headings)
    body = "".join("<tr>" + "".join(f"<td>{_html(value)}</td>" for value in row) + "</tr>" for row in rows)
    return f"<table><thead><tr>{header}</tr></thead><tbody>{body}</tbody></table>"


def html_export(bundle):
    prov = bundle["provenance"]
    labels = {row["scenario_version_id"]: row["label"] for row in bundle["scenarios"]}
    body = ["<h1>Perbandingan skenario Kendal</h1>",
            f"<p>Status hasil <strong>{_html(bundle['status'])}</strong> · {_html(prov['mode'])}</p>",
            "<h2>Jejak perhitungan</h2>",
            _table(("Bidang", "Nilai"), ((key, prov.get(key, bundle.get(key))) for key in RUN)),
            f"<p>{_html(prov['transformations'])}</p>",
            "<h2>Sumber</h2>", _table(("ID", "Penerbit", "Judul", "Lokasi", "Lisensi", "Tautan lisensi"), (
                (s["source_id"], s["publisher"], s["title"], s["source_uri"], s["license"], s["license_url"])
                for s in prov["sources"])),
            "<h2>Skenario</h2>", _table(("Versi", "Nama", "Periode", "Basis harga"), (
                (s["scenario_version_id"], s["label"], f"{s['start_year']}–{s['end_year']}",
                 f"{s['currency']} {s['price_mode']} {s['real_base_year']}") for s in bundle["scenarios"]))]
    for case in bundle["comparisons"]:
        label = labels[case["scenario_ref"]]
        body.extend([
            f"<section><h2>{_html(label)}</h2>",
            f"<p>{_html(case['scenario_ref'])} terhadap {_html(case['baseline_ref'])}</p>",
            "<h3>Kelayakan bersyarat</h3>",
            _table(("Dimensi", "Status", "Alasan", "Kondisi", "Penanggung jawab", "Pemantauan"), (
                (d["dimension"], d["status"], d["reason"], " ".join(d["conditions"]), d["responsible_party"],
                 ", ".join(d["monitoring"])) for d in case["decisions"])),
            "<h3>Metrik keputusan</h3>", _point_table(case["decision_metrics"]),
            "<h3>Ringkasan horizon operasi</h3>", _horizon_table(case["reconciliation"]["horizons"]),
            '<details class="annual"><summary>Seri tahunan</summary>',
            _point_table(case["series"]), "</details>",
            "<h3>Kesenjangan bukti</h3>",
            "<ul>" + "".join(f"<li>{_html(gap)}</li>" for gap in case["missing_evidence"]) + "</ul></section>",
        ])
    return """<!doctype html>
<html lang="id">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Perbandingan skenario Kendal</title>
<style>
body{font-family:system-ui,sans-serif;color:#14262b;margin:2rem auto;max-width:80rem;padding:0 1rem}
table{border-collapse:collapse;width:100%;margin-bottom:1rem}
td,th{border:1px solid #9caaae;text-align:left;padding:.3rem;overflow-wrap:anywhere}
th{background:#e7eff1} section{margin-top:2rem}
@media print{body{max-width:none;margin:0;padding:0;font-size:8pt}section{break-before:page}
h2,h3{break-after:avoid}thead{display:table-header-group}tr{break-inside:avoid}.annual{display:none}}
</style></head><body>""" + "".join(body) + "</body></html>"


def _point_table(points):
    fields = ("metric_id", "geography_id", "phase_id", "beneficiary_group_id",
              "value", "unit", "price_basis", "status", "method_id")
    return _table(("Metrik", "Wilayah", "Tahap", "Kelompok", "Nilai", "Unit", "Basis harga",
                   "Status", "Metode", "Waktu", "Alasan"), (
        (*(p.get(key) for key in fields), p.get("year", p.get("period")), ", ".join(p["reason_codes"]))
        for p in points
    ))



def _horizon_table(windows):
    if not windows:
        return "<p>Awal operasi aktual belum tersedia.</p>"
    rows = (
        (window["years"], window["start_year"], window["end_year"], window["covered_years"],
         metric["metric_id"], metric["value"], metric["unit"], metric["status"], metric["reason_code"])
        for window in windows for metric in window["metrics"]
    )
    return _table(("Horizon", "Awal", "Akhir", "Tahun tercakup", "Metrik", "Nilai", "Unit", "Status", "Alasan"), rows)
