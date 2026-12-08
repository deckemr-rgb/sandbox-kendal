"""Import immutable Opini/BPS statistical packages. All monetary values retain decimal precision."""

import csv
from datetime import date
from collections import Counter
from decimal import Decimal, InvalidOperation
import hashlib
import io
import json
import os
import re
import html
from pathlib import Path
import subprocess
import shutil
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_PACKAGES = ROOT / "hasil-bps" / "kendal" / "2021-2025"


def package_root():
    return Path(os.environ.get("SANDBOX_BPS_PACKAGES", DEFAULT_PACKAGES)).resolve()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def canonical(data):
    return json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()


def import_package(path, cutoff=None):
    if cutoff is not None:
        cutoff = date.fromisoformat(cutoff).isoformat()
    path = Path(path).resolve()
    manifest_bytes = path.read_bytes()
    manifest = json.loads(manifest_bytes)
    if (
        manifest.get("format") != "opini.bps.v1"
        or manifest.get("region_code") != "3324"
        or manifest.get("period") != [2021, 2025]
    ):
        raise ValueError("Kontrak paket, kabupaten atau rentang observasi berbeda.")
    files = manifest["files"]
    base = path.parent
    tables = {}
    for name, expected in files.items():
        local = (base / name).resolve()
        if not local.is_relative_to(base) or local == path:
            raise ValueError("Jalur bukti tidak sah.")
        data = local.read_bytes()
        if sha(data) != expected:
            raise ValueError(f"Checksum bukti berubah: {name}")
        if name in ("observasi.csv", "sumber.csv", "cakupan.csv"):
            tables[name] = list(csv.DictReader(io.StringIO(data.decode("utf-8"))))
    if set(tables) != {"observasi.csv", "sumber.csv", "cakupan.csv"} or "laporan.md" not in files:
        raise ValueError("Paket bukti tidak lengkap.")
    sources = {s["source_id"]: s for s in tables["sumber.csv"]}
    observations = tables["observasi.csv"]
    coverage = tables["cakupan.csv"]
    editions = []
    for s in tables["sumber.csv"]:
        url = urlsplit(s["url"])
        if (
            url.scheme != "https"
            or url.hostname not in ("kendalkab.bps.go.id", "jateng.bps.go.id", "www.bps.go.id")
            or url.username
            or url.password
        ):
            raise ValueError("URL bukti BPS tidak sah.")
        if s["raw_file"] not in files or files[s["raw_file"]] != s["sha256"]:
            raise ValueError("Checksum sumber berbeda dari isi manifest.")
        date.fromisoformat(s["edition"])
        editions.append([s["source_id"], s["edition"], s["url"]])
    content = sha(canonical([files["observasi.csv"], files["cakupan.csv"], editions]))
    if manifest["snapshot_id"] != "bps-" + content or len(observations) != manifest["observations"]:
        raise ValueError("Identitas isi atau jumlah observasi paket berbeda.")
    seen = set()
    candidates = []
    for r in observations:
        if r["region_code"] != "3324" or not 2021 <= int(r["year"]) <= 2025 or r["source_id"] not in sources:
            raise ValueError("Wilayah, periode, atau sumber observasi tidak sah.")
        identity = (r["observation_id"], r["source_id"])
        if identity in seen:
            raise ValueError("Identitas observasi ganda.")
        seen.add(identity)
        try:
            val = Decimal(r["value"])
        except InvalidOperation:
            raise ValueError("Angka desimal rusak.") from None
        if not val.is_finite():
            raise ValueError("Nilai observasi harus terbatas.")
        if r["indicator"] not in ("pdrb_adhk", "komponen_adhk") or r["dimension"] != "Total":
            continue
        if (
            r["unit"] != "miliar rupiah"
            or r["scale"] != "1000000000"
            or r["price_basis"] != "ADHK 2010"
            or val <= 0
        ):
            raise ValueError("Satuan, dasar harga atau total PDRB tidak sesuai.")
        if not cutoff or r["release_date"] <= cutoff:
            candidates.append(r)
    if not candidates:
        raise ValueError("Belum ada baseline PDRB ADHK yang terbit pada batas waktu ini.")

    def rank(r):
        src = sources[r["source_id"]]
        primary = r["indicator"] == "pdrb_adhk" and r["source_id"] != "brs2024"
        initial = r["source_id"] == "brs2024"
        return (
            int(r["year"]),
            not initial,
            src.get("retrieval") != "arsip terverifikasi",
            primary,
            r["release_date"],
        )

    best = max(candidates, key=rank)
    src = sources[best["source_id"]]
    raw = None if best["source_id"] == "exp" else json.loads((base / src["raw_file"]).read_bytes())
    if best["source_id"] == "exp":
        tool = (
            os.getenv("BPS_PDFTOTEXT")
            or shutil.which("pdftotext")
            or "E:/atlas-kendal-runtime/alat/gis/Library/bin/pdftotext.exe"
        )
        result = subprocess.run(
            [tool, "-f", "88", "-l", "88", "-layout", "-enc", "UTF-8", str(base / src["raw_file"]), "-"],
            capture_output=True,
            timeout=20,
        )
        page = result.stdout.decode("utf8", errors="replace")
        total = re.search(r"PDRB/GRDP\s+((?:[.\d]+,\d+\s*){5})", page)
        if result.returncode or not total or not re.search(r"2021\s+2022\s+2023\s+2024\*\s+2025\*\*", page):
            raise ValueError("Total dan periode tabel pengeluaran PDF tidak terverifikasi.")
        source_value = total.group(1).split()[int(best["year"]) - 2021]
    elif best["source_id"] == "brs2024":
        body = " ".join(html.unescape(re.sub("<[^>]+>", " ", raw["abstract_html"])).split())
        match = re.search(r"harga konstan 2010 mencapai Rp ([.\d]+,\d+) miliar", body)
        source_value = match.group(1) if match else ""
    else:
        table = raw["data"][1]
        if (
            str(table["tahun_data"]) != best["year"]
            or table["wilayah"] != "Kendal"
            or "Harga Konstan 2010" not in table["judul_tabel"]
        ):
            raise ValueError("Tabel mentah tidak sesuai dengan wilayah, tahun, atau basis baseline.")
        totals = [r for r in table["data"] if r["label_raw"] == "Produk Domestik Bruto"]
        cells = list(totals[0]["variables"].values()) if len(totals) == 1 else []
        source_value = cells[0]["value_raw"] if len(cells) == 1 else ""
    if source_value != best["raw_value"] or Decimal(
        source_value.replace(".", "").replace(",", ".")
    ) != Decimal(best["value"]):
        raise ValueError("Baseline tidak cocok dengan sel total pada arsip tabel resmi.")
    checks = [
        r
        for r in observations
        if r["indicator"] == "komponen_adhk"
        and r["dimension"] == "Total"
        and r["year"] == best["year"]
        and (not cutoff or r["release_date"] <= cutoff)
    ]
    if (
        best["source_id"] not in ("exp", "brs2024")
        and checks
        and abs(Decimal(checks[-1]["value"]) - Decimal(best["value"])) > Decimal(".01")
    ):
        raise ValueError("Konflik total PDRB pada pendekatan produksi dan pengeluaran.")
    eligible = observations
    snapshot_id = manifest["snapshot_id"]
    if cutoff:
        eligible = [r for r in observations if r["release_date"] <= cutoff]
        counts = Counter((r["indicator"], r["year"]) for r in eligible)
        coverage = [
            dict(
                c,
                count=counts[(c["indicator"], c["year"])],
                status=c["status"] if counts[(c["indicator"], c["year"])] else "belum tersedia pada cutoff",
            )
            for c in coverage
        ]
        snapshot_id = "bps-" + sha(
            canonical(
                [
                    manifest["snapshot_id"],
                    cutoff,
                    sorted((r["observation_id"], r["source_id"]) for r in eligible),
                ]
            )
        )
    filled = sum(c["status"] == "terisi" for c in coverage)
    partial = sum(int(c["count"]) > 0 and c["status"] != "terisi" for c in coverage)
    years = sorted({int(r["year"]) for r in eligible})
    revisions = []
    baselines = {}
    baseline_sources = {}
    for yy in years:
        same = sorted((r for r in candidates if int(r["year"]) == yy), key=lambda r: r["release_date"])
        if same:
            selected = max(same, key=rank)
            baselines[str(yy)] = selected["value"]
            baseline_sources[str(yy)] = dict(
                source_id=selected["source_id"],
                release_date=selected["release_date"],
                revision=selected["revision"],
                pointer=selected["pointer"],
                url=sources[selected["source_id"]]["url"],
            )
        monetary_releases = [r for r in same if r["indicator"] == "pdrb_adhk"]
        if len(monetary_releases) >= 2:
            same = monetary_releases
        if len(same) > 1 and same[0]["value"] != same[-1]["value"]:
            revisions.append(
                dict(
                    year=yy,
                    previous=same[0]["value"],
                    current=same[-1]["value"],
                    delta=str(Decimal(same[-1]["value"]) - Decimal(same[0]["value"])),
                    previous_release=same[0]["release_date"],
                    current_release=same[-1]["release_date"],
                    previous_source=same[0]["source_id"],
                    current_source=same[-1]["source_id"],
                )
            )
    return dict(
        snapshot_id=snapshot_id,
        package_snapshot_id=manifest["snapshot_id"],
        cutoff=cutoff,
        job_id=manifest["job_id"],
        year=int(best["year"]),
        baseline=best["value"],
        baselines=baselines,
        baseline_sources=baseline_sources,
        unit="miliar rupiah ADHK 2010",
        region_code="3324",
        source_url=src["url"],
        source_id=src["source_id"],
        source_title=src["title"],
        pointer=best["pointer"],
        published_at=best["release_date"],
        revision=best["revision"],
        revisions=revisions,
        observations=len(eligible),
        package_observations=len(observations),
        years=years,
        package_path=str(base),
        retrieval=src.get("retrieval", "langsung"),
        archived_sources=manifest.get("archived_sources", []),
        source_access_time=src.get("access_time"),
        source_archive_job=src.get("archive_job"),
        manifest_sha256=sha(manifest_bytes),
        status=manifest["status"],
        issues=manifest["issues"],
        coverage=dict(
            filled=filled,
            partial=partial,
            missing=len(coverage) - filled - partial,
            total=len(coverage),
            groups=sorted({c["group"] for c in coverage if int(c["count"]) > 0}),
            reason="Lihat cakupan.csv untuk periode kosong, keterbatasan dimensi dan konflik sumber.",
        ),
    )


def collect_snapshot(cutoff=None):
    """Enqueue a fresh official-source acquisition via Opini, then verify its complete package."""
    repo = Path(os.getenv("OPINI_REPO", "E:/Superapp/opini")).resolve()
    exe = Path(os.getenv("OPINI_BPS_EXE", repo / "bin" / "opini-bps.exe"))
    command = [str(exe)] if exe.is_file() else ["go", "run", "./cmd/opini"]
    try:
        result = subprocess.run(
            [*command, "bps", "--output", str(package_root())],
            cwd=repo,
            capture_output=True,
            encoding="utf-8",
            errors="replace",
            timeout=460,
        )
    except subprocess.TimeoutExpired:
        raise RuntimeError("Antrean job statistik Opini melewati batas waktu.") from None
    if result.returncode:
        detail = (result.stderr or result.stdout).strip().splitlines()
        raise RuntimeError(
            "Job statistik Opini gagal. "
            + (detail[-1][:350] if detail else "Periksa PostgreSQL Opini dan collector BPS.")
        )
    receipt = json.loads(result.stdout.strip().splitlines()[-1])
    file = Path(receipt["manifest"]).resolve()
    if not file.is_relative_to(package_root()) or file.parent.name != str(receipt["job_id"]):
        raise ValueError("Lokasi hasil berbeda dari direktori job.")
    return import_package(file, cutoff=cutoff)
