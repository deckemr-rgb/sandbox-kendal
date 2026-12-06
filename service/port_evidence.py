"""Local upload validation and immutable, pseudonymous evidence aggregates for the port."""

from collections import defaultdict
from contextlib import closing
import csv
from decimal import Decimal, InvalidOperation
from hashlib import sha256
import io
import json
import re
import sqlite3
from zipfile import BadZipFile, ZipFile

from defusedxml.common import DefusedXmlException
from openpyxl import load_workbook
from openpyxl.utils.exceptions import InvalidFileException

from kendal.contract import canonical_hash, canonical_json

from .kendal_macro_spatial import geography
from .store import ApiError

MAX_FILE = 5 * 1024 * 1024
MAX_ROWS = 25_000
UNKNOWN = "TIDAK_DIKETAHUI"
OUTSIDE = "LUAR_KENDAL"
STATUS = {"YA", "TIDAK", UNKNOWN}
CODE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,63}")
AMOUNT = re.compile(r"-?\d{1,17}(?:[.,]\d{1,8})?")
EVIDENCE_ID = re.compile(r"port-evidence-[0-9a-f]{64}")
HEADERS = {
    "suppliers": "id_baris tahun fase kode_pemasok kode_desa status_umkm nilai_rp basis_harga deflator_2010 rujukan_bukti".split(),
    "sme": "kode_pemasok tahun status_umkm rujukan_bukti".split(),
    "payroll": "id_baris tahun jenis_pemberi_upah kode_desa nilai_rp basis_harga deflator_2010 rujukan_bukti".split(),
}
SHEETS = {"suppliers": "Pemasok", "sme": "UMKM", "payroll": "Upah"}


class SheetError(ValueError):
    pass


def csv_template(kind):
    return "\ufeff" + ",".join(HEADERS[kind]) + "\r\n"


def _rows_xlsx(payload, kind):
    with ZipFile(io.BytesIO(payload)) as archive:
        members = archive.infolist()
        if (len(members) > 256 or sum(member.file_size for member in members) > 40 * 1024 * 1024
                or any(member.filename.lower().endswith("vbaproject.bin") for member in members)):
            raise SheetError("Paket Excel terlalu besar atau berisi makro.")
    workbook = load_workbook(io.BytesIO(payload), read_only=True, data_only=False, keep_links=False)
    try:
        sheet = (workbook[SHEETS[kind]] if SHEETS[kind] in workbook.sheetnames
                 else workbook[workbook.sheetnames[0]] if len(workbook.sheetnames) == 1 else None)
        if sheet is None:
            raise SheetError(f"Untuk workbook dengan beberapa lembar, beri nama lembar data {SHEETS[kind]}.")
        width = len(HEADERS[kind])
        if (sheet.max_row or 0) > MAX_ROWS + 1 or (sheet.max_column or 0) > width:
            raise SheetError("Lebar kolom atau jumlah baris Excel melebihi format impor.")
        sheet.reset_dimensions()
        for cells in sheet.iter_rows(max_col=width + 1):
            if any(cell.data_type == "f" for cell in cells):
                raise SheetError("Gunakan nilai tetap pada lembar data Excel. Salin hasil rumus sebagai nilai.")
            yield [cell.value for cell in cells]
    finally:
        workbook.close()


def _rows_csv(payload):
    text = payload.decode("utf-8-sig")
    header = text.splitlines()[0] if text else ""
    delimiter = ";" if header.count(";") > header.count(",") else ","
    yield from csv.reader(io.StringIO(text, newline=""), delimiter=delimiter, strict=True)


def _number(value, label):
    if not AMOUNT.fullmatch(value):
        raise ValueError(f"{label} harus berupa angka tanpa pemisah ribuan.")
    return Decimal(value.replace(",", "."))


def _row(data, kind, villages):
    year = int(data["tahun"])
    if not 2010 <= year <= 2070:
        raise ValueError("Tahun harus berada di rentang 2010–2070.")
    code = data.get("kode_pemasok")
    if code is not None and not CODE.fullmatch(code):
        raise ValueError("Kode pemasok harus berupa pengenal tanpa nama atau spasi.")
    vendor = sha256(code.casefold().encode()).hexdigest() if code else ""
    status = data.get("status_umkm", UNKNOWN).upper() or UNKNOWN
    if status not in STATUS:
        raise ValueError("status_umkm harus YA, TIDAK, atau TIDAK_DIKETAHUI.")
    documented = bool(data["rujukan_bukti"])
    if kind == "sme":
        return (year, vendor), (year, vendor, status, documented), Decimal(0)
    identity = data["id_baris"]
    if not CODE.fullmatch(identity):
        raise ValueError("Isi id_baris dengan kode catatan unik tanpa spasi.")
    location = data["kode_desa"].upper() or UNKNOWN
    if location not in villages and location not in {UNKNOWN, OUTSIDE}:
        raise ValueError("Kode desa tidak dikenal. Gunakan kode BIG Kendal, LUAR_KENDAL, atau TIDAK_DIKETAHUI.")
    amount = _number(data["nilai_rp"], "nilai_rp")
    basis = data["basis_harga"].upper()
    if basis == "NOMINAL":
        index = _number(data["deflator_2010"], "deflator_2010")
        if not 0 < index <= 10_000:
            raise ValueError("Gunakan indeks deflator positif dengan 2010 = 100.")
        amount = amount * 100 / index
    elif basis != "ADHK2010" or (data["deflator_2010"] and _number(data["deflator_2010"], "deflator_2010") != 100):
        raise ValueError("Gunakan ADHK2010 dengan deflator kosong atau 100, atau NOMINAL dengan deflator yang sesuai.")
    if abs(amount) > 10**15:
        raise ValueError("Nilai ADHK 2010 melebihi batas Rp1.000 triliun per baris.")
    if kind == "suppliers":
        phase = data["fase"].upper()
        if phase not in {"KONSTRUKSI", "OPERASI"}:
            raise ValueError("fase harus KONSTRUKSI atau OPERASI.")
        return identity.casefold(), (year, location, phase, vendor, status, documented), amount
    payer = data["jenis_pemberi_upah"].upper()
    if payer not in {"PROYEK", "PEMASOK"}:
        raise ValueError("jenis_pemberi_upah harus PROYEK atau PEMASOK.")
    return identity.casefold(), (year, location, payer, documented), amount


def parse_port_evidence(kind, file_type, payload):
    if kind not in HEADERS or file_type not in ("csv", "xlsx"):
        raise ApiError(415, "invalid_port_import_type", "Pilih jenis data impor dan berkas CSV atau XLSX.")
    if len(payload) > MAX_FILE:
        raise ApiError(413, "port_import_too_large", "Ukuran maksimum setiap berkas adalah 5 MiB.")
    rows = _rows_csv(payload) if file_type == "csv" else _rows_xlsx(payload, kind)
    amounts = defaultdict(lambda: [Decimal(0), 0])
    seen, errors, years = set(), {}, set()
    docs = 0
    villages, _ = geography()
    headers = HEADERS[kind]
    try:
        discovered = None
        for line, cells in enumerate(rows, 1):
            if line > MAX_ROWS + 1:
                raise SheetError(f"Maksimum {MAX_ROWS} baris data per berkas.")
            cells = [str(cell).strip() if cell is not None else "" for cell in cells]
            if not any(cells):
                continue
            if discovered is None:
                discovered = [value.lower() for value in cells[:len(headers)]]
                if sorted(discovered) != sorted(headers) or any(cells[len(headers):]):
                    raise SheetError("Kolom berkas harus sama dengan templat jenis impor yang dipilih.")
                continue
            try:
                if any(cells[len(headers):]) or any(len(item) > 180 for item in cells):
                    raise ValueError("Baris memuat kolom tambahan atau teks yang terlalu panjang.")
                values = dict(zip(discovered, (cells + [""] * len(headers))[:len(headers)], strict=True))
                if not values["tahun"].isascii() or not re.fullmatch(r"\d{4}", values["tahun"]):
                    raise ValueError("Isi tahun dengan empat digit.")
                key, group, amount = _row(values, kind, villages)
                if key in seen:
                    raise ValueError("Kode baris atau pasangan pemasok dan tahun berulang dalam berkas.")
                seen.add(key)
                years.add(group[0])
                docs += group[-1]
                amounts[group][0] += amount
                amounts[group][1] += 1
            except (ValueError, InvalidOperation) as error:
                errors[f"baris {line}"] = str(error)
                if len(errors) >= 12:
                    break
    except SheetError as error:
        raise ApiError(422, "invalid_port_import_sheet", str(error)) from None
    except (ValueError, InvalidFileException, BadZipFile, DefusedXmlException, csv.Error, KeyError, OSError, RuntimeError, TypeError, SyntaxError):
        raise ApiError(422, "invalid_port_import_sheet", "Berkas belum dapat dibaca. Periksa format dan header pada templat impor.") from None
    finally:
        rows.close()
    if errors or not seen:
        raise ApiError(422, "invalid_port_import_rows", "Periksa baris yang ditandai pada berkas impor." if errors else "Berkas belum memiliki baris data.", errors)
    aggregates = [{"group": list(group), "real_billion": round(float(amount / Decimal(10**9)), 9), "records": count}
                  for group, (amount, count) in sorted(amounts.items())]
    return {"kind": kind, "format": file_type, "sha256": sha256(payload).hexdigest(),
            "years": sorted(years), "records": len(seen), "documented": docs, "aggregates": aggregates}


def summary(id, evidence):
    return {"id": id, **{key: value for key, value in evidence.items() if key != "aggregates"}}


def save_port_evidence(root, kind, file_type, payload):
    evidence = parse_port_evidence(kind, file_type, payload)
    id = "port-evidence-" + canonical_hash(evidence)
    with closing(sqlite3.connect(root / "kendal-port-evidence.sqlite3", timeout=5)) as db, db:
        db.execute("CREATE TABLE IF NOT EXISTS port_evidence (id TEXT PRIMARY KEY, payload TEXT NOT NULL)")
        db.execute("INSERT OR IGNORE INTO port_evidence VALUES (?, ?)", (id, canonical_json(evidence)))
    return summary(id, evidence)


def read_port_evidence(root, kind, id):
    if not EVIDENCE_ID.fullmatch(id):
        raise ApiError(422, "invalid_port_evidence", "Identitas impor tidak sah.")
    path = root / "kendal-port-evidence.sqlite3"
    found = None
    if path.is_file():
        with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=5)) as db:
            exists = db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='port_evidence'").fetchone()
            if exists:
                found = db.execute("SELECT payload FROM port_evidence WHERE id = ?", (id,)).fetchone()
    if not found:
        raise ApiError(404, "missing_port_evidence", "Paket impor tidak ditemukan di penyimpanan lokal.")
    evidence = json.loads(found[0])
    if id != "port-evidence-" + canonical_hash(evidence) or kind != evidence["kind"]:
        raise ApiError(422, "invalid_port_evidence", "Isi atau jenis paket impor tidak cocok dengan identitasnya.")
    return evidence
