"""Read-only FS/Atlas package snapshot and worksheet locators for SB-12."""

from collections.abc import Mapping
from dataclasses import dataclass, field
from decimal import Decimal
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path, PurePosixPath
import re
from types import MappingProxyType
from xml.etree import ElementTree
from zipfile import BadZipFile, ZipFile

from kendal.contract import canonical_hash

from .sb12_series import ProjectCostInputError, number, serialized


METHOD = "finance.project_cost.v2"
IDR_PER_BILLION = Decimal("1000000000")
MODEL = "Model-Finansial-Program-Pelabuhan-Kendal-Tahap1-3.xlsx"
ASSUMPTIONS = "Buku-Asumsi.xlsx"
SOURCES = {
    "fs_canonical": ("fs", "keluaran/hasil.json"),
    "fs_build_manifest": ("fs", "keluaran/manifest-build.json"),
    "fs_finance_method": ("fs", "model/finansial.py"),
    "fs_technical": ("fs", "keluaran/teknis-pasar.json"),
    "fs_workbook": ("fs", f"keluaran/{MODEL}"),
    "fs_assumptions": ("fs", f"keluaran/{ASSUMPTIONS}"),
    "fs_economic": ("fs", "keluaran/ekonomi-kelembagaan.json"),
    "fs_sensitivity": ("fs", "keluaran/sensitivitas.json"),
    "fs_published_cases": ("fs", "keluaran/presentasi-pemda-terbit/hasil-finansial-awal.json"),
    "atlas_workbook": ("atlas", MODEL),
    "atlas_assumptions": ("atlas", ASSUMPTIONS),
    "atlas_technical": ("atlas", "teknis-pasar.json"),
    "atlas_economic": ("atlas", "ekonomi-kelembagaan.json"),
    "atlas_sensitivity": ("atlas", "sensitivitas.json"),
}
TECHNICAL_KEYS = ("financial_inputs", "capital_ledger_bn", "annual", "base_price_year")
MIRRORS = ("workbook", "assumptions", "economic", "sensitivity", "technical")
FINANCIAL_CELLS = {
    "fnpv": ("fnpv", "E", "IDR", "nominal"),
    "firr": ("firr", "F", "%", "nominal"),
    "equity_npv": ("npv_ekuitas", "I", "IDR", "nominal"),
    "equity_irr": ("irr_ekuitas", "J", "%", "nominal"),
    "dscr": ("dscr_min", "K", "x", "ratio"),
    "public_npv": ("fiskal_npv", "P", "IDR", "nominal"),
    "fs_program_gap": ("kesenjangan_program", "Q", "IDR", "nominal_pv"),
    "fs_equity_gap": ("kesenjangan_ekuitas", "R", "IDR", "nominal_pv"),
    "capex_real": ("capex_riil", "S", "IDR", "real"),
    "capex_nominal": ("capex_nominal", "T", "IDR", "nominal"),
    "funding_peak": ("pendanaan_tahunan_puncak", "U", "IDR", "nominal"),
    "modeled_equity_subscriptions": ("penyertaan_ekuitas_bruto", "W", "IDR", "nominal"),
}
ANNUAL_COLUMNS = {
    "fcff": "AD", "fcfe": "AE", "fiskal": "AR", "cfads": "AM", "layanan_utang": "AN",
    "dengan_program": "BD", "tanpa_program": "BE", "selisih_program": "BF",
}


@dataclass(frozen=True)
class ProjectCostSnapshot:
    """Immutable inputs from an explicitly authorized local FS and Atlas package."""

    package_id: str
    as_of_model: str
    effective_at: str
    review_state: str
    base_year: int
    currency: str
    price_mode: Mapping
    code_ref: str
    file_hashes: Mapping
    default_case_id: str
    case_ids: tuple[str, ...]
    _documents: Mapping = field(repr=False, compare=False)
    _workbook: Mapping = field(repr=False, compare=False)
    _assumptions: Mapping = field(repr=False, compare=False)
    _reconciliation: tuple = field(repr=False, compare=False)

    def public_metadata(self) -> dict:
        """Return package identity, file hashes and gate status for a manifest."""
        return {
            "package_id": self.package_id, "as_of_model": self.as_of_model,
            "effective_at": self.effective_at, "review_state": self.review_state,
            "base_year": self.base_year, "currency": self.currency,
            "price_mode": dict(self.price_mode), "code_ref": self.code_ref,
            "file_hashes": dict(self.file_hashes),
            "source_files": [{"source_id": source_id, "sha256": digest, "access": "local_authorized"}
                             for source_id, digest in self.file_hashes.items()],
        }

    def evidence(self, source_id: str, locator: str) -> dict:
        """Return an internal source pointer without reflecting the actual path."""
        return {"source_id": source_id, "sha256": self.file_hashes[source_id], "locator": locator}

    def internal_metadata(self) -> dict:
        return {
            **self.public_metadata(),
            "metric_mapping": {
                metric: {"canonical_field": item[0], "workbook": f"Inp_Kasus!{item[1]}",
                         "source_unit": {"IDR": "IDR billion", "%": "fraction"}.get(item[2], item[2]),
                         "unit": item[2], "basis": item[3]}
                for metric, item in FINANCIAL_CELLS.items()
            },
            "financial_money_unit_evidence": [
                self.evidence("atlas_workbook", "Sampul!B8"),
                self.evidence("fs_canonical", "/program/satuan_capex"),
            ],
            "reconciliation": serialized(self._reconciliation),
        }


def _frozen(value):
    if isinstance(value, dict):
        return MappingProxyType({key: _frozen(item) for key, item in value.items()})
    if isinstance(value, (list, tuple)):
        return tuple(_frozen(item) for item in value)
    return value


def _read_source(root, relative, source_id):
    try:
        target = (root / relative).resolve(strict=True)
        if not target.is_relative_to(root) or not target.is_file():
            raise OSError
        return target.read_bytes()
    except (OSError, RuntimeError, ValueError):
        raise ProjectCostInputError("SOURCE_UNAVAILABLE", source_id) from None


def _json(raw, source_id):
    def invalid_constant(_):
        raise ValueError

    def unique_pairs(pairs):
        value = dict(pairs)
        if len(value) != len(pairs):
            raise ValueError
        return value

    try:
        doc = json.loads(raw.decode("utf-8-sig"), parse_float=Decimal, parse_constant=invalid_constant,
                         object_pairs_hook=unique_pairs)
        if not isinstance(doc, dict):
            raise ValueError
        return doc
    except (UnicodeError, ValueError):
        raise ProjectCostInputError("INVALID_SOURCE_JSON", source_id) from None


def _shared_strings(archive):
    if "xl/sharedStrings.xml" not in archive.namelist():
        return ()
    xml = ElementTree.fromstring(archive.read("xl/sharedStrings.xml"))
    return tuple("".join(node.text or "" for node in part.iterfind(".//{*}t")) for part in xml)


def _cell_value(cell, strings):
    kind = cell.get("t", "n")
    raw = cell.findtext("{*}v")
    if kind == "inlineStr":
        return "".join(node.text or "" for node in cell.iterfind(".//{*}t"))
    if raw is None or kind == "e":
        return None
    if kind == "s":
        return strings[int(raw)]
    return number(raw, "workbook_cell") if kind == "n" else raw


def _sheet_rows(archive, member, strings):
    with archive.open(member) as stream:
        for _, row in ElementTree.iterparse(stream, events=("end",)):
            if row.tag.rsplit("}", 1)[-1] != "row":
                continue
            yield int(row.attrib["r"]), {
                re.match(r"[A-Z]+", cell.attrib["r"]).group(): _cell_value(cell, strings)
                for cell in row.iterfind("{*}c")
            }
            row.clear()


def _workbook(raw, wanted, source_id):
    try:
        with ZipFile(BytesIO(raw)) as archive:
            workbook = ElementTree.fromstring(archive.read("xl/workbook.xml"))
            relationships = ElementTree.fromstring(archive.read("xl/_rels/workbook.xml.rels"))
            members = {rel.attrib["Id"]: rel.attrib["Target"] for rel in relationships
                       if rel.get("TargetMode") != "External"}
            strings = _shared_strings(archive)
            result = {}
            for sheet in workbook.iterfind(".//{*}sheet"):
                name = sheet.attrib["name"]
                if name not in wanted:
                    continue
                relation = next(v for k, v in sheet.attrib.items() if k.endswith("}id"))
                target = members[relation]
                member = target.lstrip("/") if target.startswith("/") else f"xl/{target}"
                if not re.fullmatch(r"xl/worksheets/[^/]+\.xml", member):
                    raise ValueError
                result[name] = tuple(_sheet_rows(archive, member, strings))
            if result.keys() != wanted:
                raise ValueError
            return result
    except (BadZipFile, ElementTree.ParseError, OSError, KeyError, ValueError, AttributeError,
            IndexError, StopIteration):
        raise ProjectCostInputError("INVALID_SOURCE_WORKBOOK", source_id) from None


def update_check(check, status, reason, evidence=(), **details):
    return {"check": check, "status": status, "reason_code": reason, "evidence": list(evidence), **details}


def _source_checks(documents, file_hashes):
    checks = []
    for name in MIRRORS:
        fs_id, atlas_id = f"fs_{name}", f"atlas_{name}"
        same = file_hashes[fs_id] == file_hashes[atlas_id]
        specifics = {}
        if name == "technical":
            archive, fs = documents[atlas_id], documents[fs_id]
            specifics = {"finance_inputs_match": all(key in archive and archive[key] == fs.get(key)
                                                      for key in TECHNICAL_KEYS),
                         "variant_sections": [key for key in sorted(archive.keys() | fs.keys())
                                              if archive.get(key) != fs.get(key)]}
        checks.append(update_check(f"atlas_fs_{name}", "matched" if same else "variant",
                                   "EXACT_FILE_MATCH" if same else "ATLAS_AND_FS_VERSIONS_DIFFER",
                                   ({"source_id": i, "sha256": file_hashes[i]} for i in (atlas_id, fs_id)),
                                   **specifics))
    manifest = documents["fs_build_manifest"]
    declared = {PurePosixPath(str(part["path"]).replace("\\", "/")).name: part["sha256"]
                for part in manifest["keluaran"]}
    for source_id, (role, path) in SOURCES.items():
        if role != "fs" or source_id in ("fs_build_manifest", "fs_finance_method", "fs_published_cases"):
            continue
        filename = PurePosixPath(path).name
        expected = declared.get(filename)
        actual = file_hashes[source_id]
        checks.append(update_check("build_manifest." + source_id,
                                   "matched" if expected == actual else "variant",
                                   "DECLARED_FILE_MATCH" if expected == actual else "BUILD_MANIFEST_HASH_DIFFERS",
                                   ({"source_id": source_id, "sha256": actual},
                                    {"source_id": "fs_build_manifest", "sha256": file_hashes["fs_build_manifest"],
                                     "locator": f"/keluaran[path ends with {filename}]"})))
    parity = documents["fs_canonical"]["kasus"] == documents["fs_published_cases"]["kasus"]
    checks.append(update_check("published_canonical_cases", "matched" if parity else "variant",
                               "CANONICAL_CASES_EQUAL" if parity else "RELEASE_VARIANT",
                               ({"source_id": i, "sha256": file_hashes[i], "locator": "/kasus"}
                                for i in ("fs_canonical", "fs_published_cases"))))
    return tuple(_frozen(check) for check in checks)


def load_project_cost_snapshot(
    fs_root: str | Path, atlas_package_root: str | Path, *, expected_package_id: str | None = None,
) -> ProjectCostSnapshot:
    """Read only allowlisted artifacts. Keep the inputs pinned in memory for replay."""
    roots = {"fs": Path(fs_root).resolve(), "atlas": Path(atlas_package_root).resolve()}
    raw = {name: _read_source(roots[role], path, name) for name, (role, path) in SOURCES.items()}
    file_hashes = {name: sha256(blob).hexdigest() for name, blob in raw.items()}
    documents = {name: _json(raw[name], name) for name, (_, path) in SOURCES.items() if path.endswith(".json")}
    canonical = documents["fs_canonical"]
    try:
        default = canonical["kasus_dasar"]
        case_ids = tuple(case["id"] for case in canonical["kasus"])
        as_of_model = canonical["tanggal_dasar"]
        base_year = documents["atlas_technical"]["base_price_year"]
        if (as_of_model != "2026-12-01" or base_year != 2026
                or any(not isinstance(case, str) or not re.fullmatch(r"1[24]-S-[A-E]-[a-z_-]+", case)
                       for case in case_ids)
                or len(set(case_ids)) != len(case_ids) or default not in case_ids):
            raise ValueError
        checks = _source_checks(documents, file_hashes)
    except (KeyError, TypeError, ValueError):
        raise ProjectCostInputError("INVALID_SOURCE_SCHEMA", "canonical_package") from None

    effective_at = "2026-12-03"
    review = "F1_SCOPE_APPROVED_MODEL_UNVERIFIED"
    price_mode = {"financial": "nominal", "economic": "real", "capital_register": "real"}
    payload = {"method": METHOD, "hashes": file_hashes, "as_of_model": as_of_model,
               "effective_at": effective_at, "review_state": review, "base_year": base_year,
               "currency": "IDR", "price_mode": price_mode}
    package_id = "kendal-fs-" + canonical_hash(payload)
    if expected_package_id is not None and expected_package_id != package_id:
        raise ProjectCostInputError("PACKAGE_ID_MISMATCH", "project_cost_snapshot")
    workbook = _workbook(raw["atlas_workbook"], {"Sampul", "Inp_Kasus", "Inp_Seri", "Inp_Umum", "Ekon_Hasil"}, "atlas_workbook")
    cover = dict(workbook["Sampul"]).get(8, {}).get("B")
    currency_unit = canonical.get("program", {}).get("satuan_capex")
    if not all(isinstance(label, str) and re.search(r"\bmiliar\b", label, re.I)
               for label in (cover, currency_unit)):
        raise ProjectCostInputError("UNSUPPORTED_FINANCIAL_MONEY_UNIT", "canonical_and_workbook")
    assumptions = _workbook(raw["atlas_assumptions"], {"Asumsi_F1", "Model_F4"}, "atlas_assumptions")
    return ProjectCostSnapshot(package_id, as_of_model, effective_at, review, base_year, "IDR",
                               _frozen(price_mode), METHOD, _frozen(file_hashes), default, case_ids,
                               _frozen(documents), _frozen(workbook), _frozen(assumptions), checks)
