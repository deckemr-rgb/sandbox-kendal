"""Ekstraksi deterministik proposal -> ProposalImportResponse (kontrak v4 API) dan konfirmasi manusia.

Aturan: label + pemisah ditemukan -> nilai diinterpretasi dengan aturan di ``rules``. Hanya nilai sah, tidak ambigu dan
berkeyakinan >= ambang (bawaan ``extraction_confidence_threshold`` = 0,8) yang diisi; selebihnya kosong dengan alasan.
Bidang yang tidak disebut dokumen tidak muncul. Semua bidang berstatus ``needs_confirmation`` sampai manusia
mengonfirmasi; hanya yang dikonfirmasi masuk ke draf proyek. Model bahasa mati secara bawaan (lihat ``language_model``).
"""
import hashlib
import re

from .. import contract_v4
from . import language_model, readers, rules

EXTRACTOR_VERSION = "intake-v1"
SEPARATOR = r"(?:\s*[:=|]\s*|\s+(?=(?:sebesar|senilai)\b)\s*)"


def _spec(label, interpret, unit_required=False):
    return {"label": re.compile(r"^(?:\d+[.)]\s*)?(?:%s)%s(.*)$" % (label, SEPARATOR), re.I),
            "interpret": interpret, "unit_required": unit_required}


FIELDS = {
    "nama_proyek": _spec(r"nama\s+(?:proyek|kegiatan)|judul\s+proyek", rules.interpret_text),
    "belanja_konstruksi": _spec(r"(?:belanja|biaya|nilai|anggaran)\s+konstruksi", rules.interpret_money, True),
    "belanja_operasi_tahunan": _spec(r"(?:belanja|biaya)\s+operasi(?:\s+(?:dan\s+pemeliharaan\s+)?tahunan)?",
                                     rules.interpret_money, True),
    "kapasitas": _spec(r"kapasitas(?:\s+(?:terpasang|rencana|desain|layanan))?", rules.interpret_capacity, True),
    "luas_lahan": _spec(r"luas\s+(?:lahan|tapak|lokasi)", rules.interpret_area, True),
    "kecamatan": _spec(r"kecamatan|kec\.", rules.interpret_district),
    "desa": _spec(r"desa(?:\s*/\s*kelurahan)?|kelurahan", rules.interpret_village),
    "lokasi_lintang": _spec(r"lintang|latitude|lat\.?", rules.interpret_axis("lat"), True),
    "lokasi_bujur": _spec(r"bujur|longitude|lon\.?|long\.?", rules.interpret_axis("lon"), True),
    "mulai_konstruksi": _spec(r"(?:tanggal\s+)?mulai\s+konstruksi", rules.interpret_date),
    "selesai_konstruksi": _spec(r"(?:tanggal\s+)?selesai\s+konstruksi", rules.interpret_date),
    "mulai_operasi": _spec(r"(?:tanggal\s+)?mulai\s+operasi", rules.interpret_date),
}
PAIR_LABEL = re.compile(r"^(?:koordinat|titik\s+lokasi|lokasi\s+koordinat)%s(.*)$" % SEPARATOR, re.I)
CONFIRMABLE_UNITS = {"belanja_konstruksi": "IDR", "belanja_operasi_tahunan": "IDR", "lokasi_lintang": "derajat",
                     "lokasi_bujur": "derajat"}
CURRENCY_HEADER = re.compile(r"\((?:dalam\s+)?(?:ribu|juta|miliar|milyar)?\s*(?:rp\.?|rupiah|idr)\)|dalam\s+"
                             r"(?:ribu|juta|miliar|milyar)?\s*(?:rp\.?|rupiah)", re.I)


class ExtractionError(ValueError):
    """Isian tidak sah: ``fields`` memetakan nama field ke pesan (untuk 422 invalid_input)."""

    def __init__(self, fields):
        super().__init__(str(fields))
        self.fields = fields


def threshold():
    return float(contract_v4.default("extraction_confidence_threshold"))


def import_id_for(content, content_type, use_language_model):
    digest = hashlib.sha256(content + b"|" + content_type.encode() + (b"|llm" if use_language_model else b"")
                            + b"|" + EXTRACTOR_VERSION.encode()).hexdigest()
    return "impor-" + digest[:20]


def _candidates(lines):
    """(field, line, remainder, header) untuk setiap baris berlabel; koordinat pasangan memakai field 'koordinat'."""
    header = None
    for line in lines:
        text = line.text
        if " | " in text and CURRENCY_HEADER.search(text):
            header = text
        elif " | " not in text:
            header = None
        pair = PAIR_LABEL.match(text)
        if pair:
            yield "koordinat", line, pair.group(1), header
            continue
        for name, spec in FIELDS.items():
            match = spec["label"].match(text)
            if match:
                yield name, line, match.group(1), header
                break


def _field(name, parsed, line, quote, limit):
    entry = {"field": name, "value": parsed.value, "unit": parsed.unit, "page": line.page, "quote": quote,
             "confidence": round(parsed.confidence, 4), "needs_confirmation": True,
             "reason_codes": list(parsed.reasons)}
    if parsed.value is not None and parsed.confidence < limit:
        entry.update(value=None, unit=None)
        entry["reason_codes"].append("keyakinan_di_bawah_ambang")
    elif parsed.value is None and "keyakinan_di_bawah_ambang" not in entry["reason_codes"]:
        entry["reason_codes"].append("keyakinan_di_bawah_ambang")
    if parsed.value is not None and line.page is None:
        entry["reason_codes"].append("halaman_tidak_tersedia")
    return entry


def _quote(line, remainder):
    text = rules.mask_pii(remainder.strip(" |") or line.text)
    return text[:200]


def extract_lines(lines, *, use_language_model=False, language_model_fn=None):
    """-> (respons ProposalImportResponse tanpa import_id, catatan internal)."""
    limit = threshold()
    groups, pii = {}, set()
    for line in lines:
        pii.update(rules.pii_kinds(line.text))
    for name, line, remainder, header in _candidates(lines):
        groups.setdefault(name, []).append((line, remainder, header))
    district_code = None
    out, internal = {}, {}

    def settle(name, results):
        """Pilih hasil: nilai bertentangan -> kosong; satu nilai sah -> isi; selain itu kegagalan pertama."""
        good = [(line, rem, parsed) for line, rem, parsed in results if parsed.ok and parsed.confidence >= limit]
        distinct = {parsed.value for _, _, parsed in good}
        if len(distinct) > 1:
            line, rem, _ = good[0]
            parsed = rules.fail("nilai_ganda_bertentangan")
            return _field(name, parsed, line, _quote(line, rem), limit), parsed
        if good:
            line, rem, parsed = good[0]
            if rules.pii_kinds(rem) and name == "nama_proyek":
                parsed = rules.fail("data_pribadi")
                return _field(name, parsed, line, _quote(line, rem), limit), parsed
            return _field(name, parsed, line, _quote(line, rem), limit), parsed
        line, rem, parsed = results[0]
        return _field(name, parsed, line, _quote(line, rem), limit), parsed

    for name in ("kecamatan",):
        if name in groups:
            results = [(line, rem, FIELDS[name]["interpret"](rem, header)) for line, rem, header in groups[name]]
            entry, parsed = settle(name, results)
            out[name] = entry
            internal[name] = parsed.extra
            district_code = parsed.extra.get("code") if entry["value"] else None
    for name, items in groups.items():
        if name in ("kecamatan", "koordinat"):
            continue
        if name == "desa":
            results = [(line, rem, rules.interpret_village(rem, header, district_code=district_code))
                       for line, rem, header in items]
        else:
            results = [(line, rem, FIELDS[name]["interpret"](rem, header)) for line, rem, header in items]
        entry, parsed = settle(name, results)
        out[name] = entry
        internal[name] = parsed.extra
    for line, rem, _ in groups.get("koordinat", []):
        lat, lon = rules.interpret_pair(rem)
        for name, parsed in (("lokasi_lintang", lat), ("lokasi_bujur", lon)):
            if name not in out or (out[name]["value"] is None and parsed.ok):
                out[name] = _field(name, parsed, line, _quote(line, rem), limit)
    # jadwal lintas-field: hanya nilai terisi yang diperiksa, pelanggar dikosongkan dengan alasan
    problems = rules.check_schedule({k: v["value"] for k, v in out.items() if v["value"]})
    for name, reason in problems.items():
        out[name].update(value=None, unit=None, confidence=0.4)
        out[name]["reason_codes"] += [reason, "keyakinan_di_bawah_ambang"]
    notes = {"language_model": "nonaktif", "pii_terdeteksi": sorted(pii)}
    if use_language_model:
        notes["language_model"] = language_model.apply(lines, out, language_model_fn, limit, _field)
    fields = [out[name] for name in FIELDS if name in out]
    unconfirmed = [entry["field"] for entry in fields if entry["value"] is None]
    return {"fields": fields, "unconfirmed": unconfirmed}, {"extra": internal, "notes": notes}


def extract(content, content_type, filename="", *, use_language_model=False, language_model_fn=None):
    """Ekstraksi penuh dari byte berkas. Menaikkan ``readers.ReadError`` untuk berkas rusak/besar/tak cocok."""
    lines = readers.read_bytes(content, content_type, filename)
    response, internal = extract_lines(lines, use_language_model=use_language_model,
                                       language_model_fn=language_model_fn)
    response["import_id"] = import_id_for(content, content_type, use_language_model)
    contract_v4.validate("ProposalImportResponse", response, api=True)
    return response, internal


def normalize_confirmed(item):
    """Validasi satu field yang dikonfirmasi manusia memakai aturan yang sama. -> (nilai, satuan, alasan|None)."""
    name, value, unit = item["field"], item["value"], (item.get("unit") or "").strip()
    spec = FIELDS[name]
    if spec["unit_required"] and not unit:
        return None, None, "satuan wajib"
    if name in ("belanja_konstruksi", "belanja_operasi_tahunan"):
        if unit.upper() not in ("IDR", "RP", "RUPIAH"):
            return None, None, "satuan tidak cocok (gunakan IDR)"
        text = f"IDR {value}"
    elif name in ("lokasi_lintang", "lokasi_bujur"):
        if unit.lower() not in ("derajat", "°"):
            return None, None, "satuan tidak cocok (gunakan derajat)"
        text = value
    elif spec["unit_required"]:
        text = f"{value} {unit}"
    else:
        text = value
    parsed = spec["interpret"](text, None)
    if not parsed.ok:
        return None, None, (parsed.reasons[0] if parsed.reasons else "nilai_tidak_sah").replace("_", " ")
    if spec["unit_required"] and name not in ("belanja_konstruksi", "belanja_operasi_tahunan") \
            and parsed.unit.lower() != unit.lower() and parsed.unit.lower() != unit.lower().replace("hektar", "ha"):
        return None, None, "satuan tidak cocok"
    return parsed.value, parsed.unit, None


def confirm(record, confirmed):
    """Terapkan konfirmasi manusia pada catatan impor tersimpan.

    -> (draf field: dict, rejected: list). Menaikkan ``ExtractionError`` (422) untuk field tak dikenal/tak disebut,
    ganda, satuan hilang atau nilai tidak sah. Hanya field yang dikonfirmasi masuk ke draf.
    """
    known = {entry["field"]: entry for entry in record["response"]["fields"]}
    errors, seen = {}, set()
    for item in confirmed:
        name = item["field"]
        if name in seen:
            errors[name] = "field dikonfirmasi lebih dari sekali"
        seen.add(name)
        if name not in known:
            errors[name] = "field tidak disebut pada impor"
    if errors:
        raise ExtractionError(errors)
    draft, rejected = {}, []
    for item in confirmed:
        name = item["field"]
        value, unit, problem = normalize_confirmed(item)
        if problem:
            key = f"{name}.unit" if "satuan" in problem else name
            errors[key] = problem
            continue
        if name == "nama_proyek" and rules.pii_kinds(value):
            rejected.append({"field": name, "reason": "data_pribadi_ditolak"})
            continue
        extracted = known[name]
        same = extracted["value"] == value and extracted["unit"] == unit
        draft[name] = {"value": value, "unit": unit, "page": extracted["page"] if same else None,
                       "quote": extracted["quote"] if same else None,
                       "source": "ekstraksi_dikonfirmasi" if same else "diisi_manusia"}
    if errors:
        raise ExtractionError(errors)
    problems = rules.check_schedule({k: v["value"] for k, v in draft.items() if k in (
        "mulai_konstruksi", "selesai_konstruksi", "mulai_operasi")})
    if problems:
        raise ExtractionError({name: reason.replace("_", " ") for name, reason in problems.items()})
    return draft, rejected
