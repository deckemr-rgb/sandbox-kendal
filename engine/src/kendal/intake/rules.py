"""Aturan deterministik impor: angka, satuan, tanggal, koordinat di Kendal, nama wilayah, data pribadi.

Setiap fungsi ``interpret_*`` mengembalikan ``Parsed``: nilai terisi hanya bila sah dan tidak ambigu.
Tidak ada tebakan: ambigu atau tidak sah menghasilkan nilai ``None`` dengan kode alasan.
"""
import re
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal, InvalidOperation
from functools import lru_cache

from ..contract import CONTRACTS, read_json

MONEY_MULTIPLIERS = {"ribu": Decimal(10) ** 3, "juta": Decimal(10) ** 6, "jt": Decimal(10) ** 6,
                     "miliar": Decimal(10) ** 9, "milyar": Decimal(10) ** 9, "triliun": Decimal(10) ** 12}
QUANTITY_UNITS = {
    "teu": "TEU", "ton/tahun": "ton/tahun", "ton": "ton", "m3/hari": "m3/hari", "m³": "m3", "m3": "m3",
    "orang": "orang", "unit": "unit", "kva": "kVA", "mva": "MVA", "mw": "MW", "kw": "kW",
    "liter/detik": "liter/detik", "l/detik": "liter/detik", "kendaraan": "kendaraan", "siswa": "siswa",
    "tempat tidur": "tempat tidur", "kapal": "kapal", "rumah tangga": "rumah tangga", "kk": "KK",
    "penumpang": "penumpang",
}
AREA_UNITS = {"hektar": "ha", "ha": "ha", "km²": "km2", "km2": "km2", "m²": "m2", "m2": "m2"}
APPROXIMATE = re.compile(r"\b(sekitar|kurang lebih|kira-kira|perkiraan|estimasi|lebih dari|maksimal|minimal|"
                         r"hingga|belum pasti|tentatif)\b|[±~]", re.I)
NUMBER = r"\d[\d.,]*"
MONTHS = {"januari": 1, "februari": 2, "maret": 3, "april": 4, "mei": 5, "juni": 6, "juli": 7, "agustus": 8,
          "september": 9, "oktober": 10, "november": 11, "desember": 12, "jan": 1, "feb": 2, "mar": 3, "apr": 4,
          "jun": 6, "jul": 7, "agu": 8, "ags": 8, "sep": 9, "okt": 10, "nov": 11, "des": 12}
MARGIN_DEGREES = 0.08  # selisih terhadap sebaran titik tengah desa agar garis pantai dan batas tidak terpotong


@dataclass
class Parsed:
    value: "str | None" = None
    unit: "str | None" = None
    confidence: float = 0.95
    reasons: list = field(default_factory=list)
    extra: dict = field(default_factory=dict)

    @property
    def ok(self):
        return self.value is not None


def fail(*reasons, confidence=0.4, **extra):
    return Parsed(None, None, confidence, list(reasons), extra)


def plain(value):
    text = format(value.normalize(), "f")
    return text.rstrip("0").rstrip(".") if "." in text else text


def parse_number(token, *, scaled=False):
    """(Decimal, None) atau (None, kode). Format Indonesia: titik ribuan, koma desimal."""
    token = token.rstrip(".,")
    if not re.fullmatch(NUMBER, token):
        return None, "angka_tidak_sah"
    dots, commas = token.count("."), token.count(",")
    try:
        if dots and commas:
            decimal = "." if token.rfind(".") > token.rfind(",") else ","
            thousands = "," if decimal == "." else "."
            whole, _, fraction = token.rpartition(decimal)
            if thousands in fraction or not re.fullmatch(r"\d{1,3}(?:%s\d{3})*" % re.escape(thousands), whole):
                return None, "angka_ambigu"
            return Decimal(whole.replace(thousands, "") + "." + fraction), None
        if dots or commas:
            sep = "." if dots else ","
            parts = token.split(sep)
            if len(parts) > 2:
                if all(len(part) == 3 for part in parts[1:]) and 1 <= len(parts[0]) <= 3:
                    return Decimal("".join(parts)), None
                return None, "angka_ambigu"
            if len(parts[1]) == 3:
                if sep == "." and not scaled:
                    return Decimal("".join(parts)), None
                return None, "angka_ambigu"
            return Decimal(parts[0] + "." + parts[1]), None
        return Decimal(token), None
    except InvalidOperation:
        return None, "angka_tidak_sah"


def header_currency(header):
    """Pengali dari judul kolom seperti "(juta Rp)" atau "dalam miliar rupiah"; None bila tidak ada."""
    if not header:
        return None
    match = re.search(r"\((?:dalam\s+)?(ribu|juta|miliar|milyar)?\s*(?:rp\.?|rupiah|idr)\)|"
                      r"dalam\s+(ribu|juta|miliar|milyar)?\s*(?:rp\.?|rupiah)", header, re.I)
    if not match:
        return None
    word = (match.group(1) or match.group(2) or "").lower()
    return MONEY_MULTIPLIERS.get(word, Decimal(1))


def interpret_money(text, header=None):
    if APPROXIMATE.search(text):
        return fail("nilai_perkiraan", confidence=0.6)
    prefixed = re.search(rf"(?:\brp\.?|\bidr)\s*({NUMBER})(?:\s*({'|'.join(MONEY_MULTIPLIERS)})\b)?", text, re.I)
    suffixed = re.search(rf"({NUMBER})\s*({'|'.join(MONEY_MULTIPLIERS)})?[\s|]*(?:rupiah|idr)\b", text, re.I)
    match = prefixed or suffixed
    if match:
        token, word = match.group(1), (match.group(2) or "").lower()
        multiplier = MONEY_MULTIPLIERS.get(word, Decimal(1))
    else:
        found = re.search(NUMBER, text)
        if not found:
            return fail("nilai_tidak_ditemukan")
        other = re.match(r"[\s|]*([A-Za-z²³/]+)", text[found.end():])
        if other and other.group(1).lower() in {*QUANTITY_UNITS, *AREA_UNITS}:
            return fail("satuan_tidak_cocok")
        multiplier = header_currency(header)
        if multiplier is None:
            return fail("satuan_hilang")
        token = found.group(0)
        word = ""
    amount, problem = parse_number(token, scaled=bool(word))
    if problem:
        return fail(problem)
    return Parsed(plain(amount * multiplier), "IDR")


def _interpret_quantity(text, allowed, other_classes):
    if APPROXIMATE.search(text):
        return fail("nilai_perkiraan", confidence=0.6)
    found = re.search(NUMBER, text)
    if not found:
        return fail("nilai_tidak_ditemukan")
    tail = text[found.end():]
    names = sorted(allowed, key=len, reverse=True)
    match = re.match(r"[\s|]*(" + "|".join(re.escape(name) for name in names) + r")(?![A-Za-z0-9²³])", tail, re.I)
    if not match:
        word = re.match(r"[\s|]*([A-Za-z²³/]+)", tail)
        if word and (word.group(1).lower() in other_classes or re.match(r"(rp|idr|rupiah)$", word.group(1), re.I)):
            return fail("satuan_tidak_cocok")
        return fail("satuan_tidak_dikenal" if word else "satuan_hilang")
    amount, problem = parse_number(found.group(0))
    if problem:
        return fail(problem)
    return Parsed(plain(amount), allowed[match.group(1).lower()])


def interpret_capacity(text, header=None):
    return _interpret_quantity(text, QUANTITY_UNITS, set(AREA_UNITS))


def interpret_area(text, header=None):
    return _interpret_quantity(text, AREA_UNITS, set(QUANTITY_UNITS))


def parse_date(text):
    """Tanggal ISO dari "2027-03-01", "1/3/2027" (hari dahulu) atau "1 Maret 2027"; None bila tidak lengkap/tidak sah."""
    for pattern, order in ((r"(\d{4})-(\d{1,2})-(\d{1,2})", "ymd"), (r"(\d{1,2})[/-](\d{1,2})[/-](\d{4})", "dmy"),
                           (r"(\d{1,2})\s+([A-Za-z]+)\.?\s+(\d{4})", "dMy")):
        match = re.search(pattern, text)
        if not match:
            continue
        a, b, c = match.groups()
        try:
            if order == "ymd":
                return date(int(a), int(b), int(c)), None
            if order == "dmy":
                return date(int(c), int(b), int(a)), None
            month = MONTHS.get(b.lower())
            return (date(int(c), month, int(a)), None) if month else (None, "tanggal_tidak_sah")
        except ValueError:
            return None, "tanggal_tidak_sah"
    return None, "tanggal_tidak_lengkap"


def interpret_date(text, header=None):
    if APPROXIMATE.search(text):
        return fail("nilai_perkiraan", confidence=0.6)
    value, problem = parse_date(text)
    return fail(problem) if problem else Parsed(value.isoformat(), None)


def interpret_text(text, header=None):
    value = re.sub(r"\s+", " ", text).strip(" |:;")
    return Parsed(value[:200], None) if value else fail("nilai_tidak_ditemukan")


@lru_cache
def geography():
    index = read_json(CONTRACTS / "county" / "geography-index.json")
    lat = [item["centroidLat"] for item in index["desa"]]
    lon = [item["centroidLon"] for item in index["desa"]]
    return {"index": index, "lat": (min(lat) - MARGIN_DEGREES, max(lat) + MARGIN_DEGREES),
            "lon": (min(lon) - MARGIN_DEGREES, max(lon) + MARGIN_DEGREES)}


def _degrees(text, axis):
    """Derajat desimal bertanda dari satu angka (dengan LS/LU/BT/BB opsional)."""
    if re.search(r"°\s*\d+\s*['′]", text):
        return None, "koordinat_format_tidak_dikenal"
    match = re.search(r"([-+−]?)\s*(\d{1,3}(?:[.,]\d+)?)\s*°?\s*(LS|LU|BT|BB)?", text, re.I)
    if not match:
        return None, "nilai_tidak_ditemukan"
    value = Decimal(match.group(2).replace(",", "."))
    if match.group(1) in ("-", "−"):
        value = -value
    hemisphere = (match.group(3) or "").upper()
    if hemisphere:
        if (axis == "lat") != (hemisphere in ("LS", "LU")):
            return None, "koordinat_tidak_sah"
        if hemisphere in ("LS", "BB"):
            value = -abs(value)
    return value, None


def check_axis(value, axis):
    limit = 90 if axis == "lat" else 180
    if abs(value) > limit:
        return "koordinat_tidak_sah"
    low, high = geography()[axis]
    return None if low <= float(value) <= high else "koordinat_di_luar_kendal"


def interpret_axis(axis):
    def run(text, header=None):
        if APPROXIMATE.search(text):
            return fail("nilai_perkiraan", confidence=0.6)
        value, problem = _degrees(text, axis)
        problem = problem or check_axis(value, axis)
        return fail(problem) if problem else Parsed(plain(value), "derajat")
    return run


def interpret_pair(text):
    """Koordinat "lintang, bujur" dalam satu baris: (Parsed lintang, Parsed bujur)."""
    if APPROXIMATE.search(text):
        return fail("nilai_perkiraan", confidence=0.6), fail("nilai_perkiraan", confidence=0.6)
    numbers = re.findall(r"[-+−]?\s*\d{1,3}(?:[.,]\d+)?", text)
    if len(numbers) != 2:
        bad = fail("koordinat_tidak_lengkap")
        return bad, fail("koordinat_tidak_lengkap")
    return interpret_axis("lat")(numbers[0]), interpret_axis("lon")(numbers[1])


def _norm_name(text):
    text = re.sub(r"\(.*?\)", " ", text.lower())
    text = re.sub(r"\b(kecamatan|kec|desa|ds|kelurahan|kel)\b\.?", " ", text)
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


@lru_cache
def _names():
    index = geography()["index"]
    districts = {}
    for item in index["kecamatan"]:
        districts.setdefault(_norm_name(item["nama"]), []).append(item)
    villages = {}
    for item in index["desa"]:
        villages.setdefault(_norm_name(item["nama"]), []).append(item)
    return districts, villages


def interpret_district(text, header=None):
    name = re.split(r"[,;(]", text, 1)[0]
    hits = _names()[0].get(_norm_name(name), [])
    if len(hits) != 1:
        return fail("wilayah_tidak_dikenal")
    return Parsed(hits[0]["nama"], None, extra={"code": hits[0]["id"]})


def interpret_village(text, header=None, *, district_code=None):
    name = re.split(r"[,;(]", text, 1)[0]
    hits = _names()[1].get(_norm_name(name), [])
    if district_code:
        hits = [item for item in hits if item["districtId"] == district_code] or hits
    if not hits:
        return fail("wilayah_tidak_dikenal")
    if len(hits) > 1:
        return fail("nama_wilayah_ambigu")
    return Parsed(hits[0]["nama"], None, extra={"code": hits[0]["id"], "district_code": hits[0]["districtId"]})


def check_schedule(values):
    """Peta field -> kode alasan untuk pelanggaran jadwal pada nilai tanggal ISO yang tersedia."""
    start, end, operation = (values.get(key) for key in ("mulai_konstruksi", "selesai_konstruksi", "mulai_operasi"))
    problems = {}
    if start and end and start > end:
        problems["mulai_konstruksi"] = problems["selesai_konstruksi"] = "jadwal_terbalik"
    if end and operation and operation < end:
        problems["mulai_operasi"] = "operasi_sebelum_konstruksi_selesai"
    return problems


PII_PATTERNS = (
    ("nik", re.compile(r"(?<!\d)\d{16}(?!\d)")),
    ("telepon", re.compile(r"(?<![\d.,])(?:\+62|62|0)\s?8\d{2}[\s-]?\d{3,4}[\s-]?\d{2,5}(?!\d)")),
    ("telepon", re.compile(r"(?<![\d.,])\(?0\d{2,3}\)?[\s-]\d{6,8}(?!\d)")),
    ("email", re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")),
)
MASK = "[DISEMBUNYIKAN]"


def pii_kinds(text):
    return sorted({kind for kind, pattern in PII_PATTERNS if pattern.search(text)})


def mask_pii(text):
    for _, pattern in PII_PATTERNS:
        text = pattern.sub(MASK, text)
    return text
