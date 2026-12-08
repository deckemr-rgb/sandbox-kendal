"""Snapshot import rejects evidence drift and respects the vintage of each cell."""

from pathlib import Path
import csv
import json

import pytest

from service.bps_source import canonical, import_package, sha


def make_package(folder: Path):
    src = "brs2024"
    (folder / "raw").mkdir()
    (folder / "raw" / "release.json").write_bytes(
        canonical({"abstract_html": "harga konstan 2010 mencapai Rp 37.201,45 miliar"})
    )

    def table(name, rows):
        with (folder / name).open("w", newline="", encoding="utf8") as stream:
            writer = csv.DictWriter(stream, fieldnames=rows[0])
            writer.writeheader()
            writer.writerows(rows)

    raw_sha = sha((folder / "raw/release.json").read_bytes())
    url = "https://kendalkab.bps.go.id/id/pressrelease/2025/02/28/466/pertumbuhan-ekonomi.html"
    table(
        "sumber.csv",
        [
            dict(
                source_id=src,
                title="Rilis",
                url=url,
                edition="2025-02-28",
                release_date="2025-02-28",
                raw_file="raw/release.json",
                sha256=raw_sha,
            )
        ],
    )
    table(
        "observasi.csv",
        [
            dict(
                region_code="3324",
                year="2024",
                source_id=src,
                indicator="pdrb_adhk",
                observation_id="1",
                dimension="Total",
                unit="miliar rupiah",
                raw_value="37.201,45",
                value="37201.45",
                scale="1000000000",
                price_basis="ADHK 2010",
                release_date="2025-02-28",
                pointer="Abstraksi",
                revision="rilis awal",
            )
        ],
    )
    table(
        "cakupan.csv",
        [dict(group="Ukuran ekonomi", indicator="pdrb_adhk", year="2024", count=1, status="terisi")],
    )
    (folder / "laporan.md").write_text("Telusur sel lengkap.")
    names = ["sumber.csv", "observasi.csv", "cakupan.csv", "laporan.md", "raw/release.json"]
    files = {name: sha((folder / name).read_bytes()) for name in names}
    content = sha(canonical([files["observasi.csv"], files["cakupan.csv"], [[src, "2025-02-28", url]]]))
    m = dict(
        format="opini.bps.v1",
        region_code="3324",
        period=[2021, 2025],
        snapshot_id="bps-" + content,
        job_id="42",
        files=files,
        observations=1,
        issues=[],
        status="parsial",
    )
    path = folder / "manifest.json"
    path.write_bytes(canonical(m))
    return path


def test_exact_baseline_and_cutoff(tmp_path):
    p = make_package(tmp_path)
    assert import_package(p)["baselines"] == {"2024": "37201.45"}
    assert import_package(p, "2025-02-28")["baseline"] == "37201.45"
    assert import_package(p, "2025-02-28")["snapshot_id"] != import_package(p)["snapshot_id"]
    with pytest.raises(ValueError, match="Belum ada baseline"):
        import_package(p, "2025-02-27")


def test_corrupt_evidence_rejected(tmp_path):
    p = make_package(tmp_path)
    (tmp_path / "raw/release.json").write_text("berubah")
    with pytest.raises(ValueError, match="Checksum"):
        import_package(p)


def test_raw_reconstruction_rejects_forged_scalar(tmp_path):
    p = make_package(tmp_path)
    m = json.loads(p.read_bytes())
    # A faulty producer can re-hash its CSV, yet contradict the BPS release.
    csvfile = tmp_path / "observasi.csv"
    csvfile.write_bytes(csvfile.read_bytes().replace(b"37201.45", b"37211.45"))
    m["files"]["observasi.csv"] = sha(csvfile.read_bytes())
    with (tmp_path / "sumber.csv").open(encoding="utf8") as f:
        s = next(csv.DictReader(f))
    m["snapshot_id"] = "bps-" + sha(
        canonical(
            [
                m["files"]["observasi.csv"],
                m["files"]["cakupan.csv"],
                [[s["source_id"], s["edition"], s["url"]]],
            ]
        )
    )
    p.write_bytes(canonical(m))
    with pytest.raises(ValueError, match="sel total"):
        import_package(p)
