"""Validasi ``TheoryRule`` (KS-15, K03).

Satu-satunya jalan sebuah aturan dianggap sah. Skema beku
``contracts/kendal/v4/schema.json#/$defs/TheoryRule`` diperiksa lebih dulu, lalu ditambah
pemeriksaan yang tidak dapat dinyatakan skema: rujukan dan halaman harus nyata (bukan kosong,
nol, atau di luar jumlah halaman sumber yang tercatat), rentang tanggal masuk akal, dan nilai
bukan angka tak hingga. Aturan tanpa rujukan atau halaman ditolak dengan ``ValueError``.

Konvensi halaman: bilangan bulat >= 1 berarti indeks halaman berkas sumber (halaman pertama
berkas = 1, bukan nomor cetak), supaya pembaca dapat membuka halaman yang sama.
"""
from datetime import date
import math
import re

from kendal.contract_v4 import schema_errors

FAMILIES = (
    "pendidikan", "kesehatan", "pasar_rakyat", "pemerintahan", "pelayanan_sosial", "budaya",
    "olahraga", "keselamatan", "kebencanaan", "transportasi", "utilitas", "rth",
)
APPROVALS = ("usulan", "disetujui", "ditarik")
MODES = ("keputusan", "demo")
PLACEHOLDER_OWNER = "belum_ditetapkan"
_SLUG = re.compile(r"[^a-z0-9]+")


def slug(text):
    """Teks bebas menjadi potongan ID aman (``[a-z0-9_]``)."""
    return _SLUG.sub("_", str(text).casefold()).strip("_") or "x"


def indicator_id(rule):
    """ID indikator: aturan dengan keluarga, tingkat layanan dan variabel sama menyasar indikator sama."""
    return f"{rule['family_id']}:{slug(rule['level'])}:{slug(rule['variable'])}"


def parse_date(text):
    return date.fromisoformat(text)


def rule_problems(rule, sources=None):
    """Daftar masalah (kosong bila sah). ``sources``: peta ``source_id`` -> entri sumber katalog.

    Bila ``sources`` diberikan, ``reference.source_id`` harus terdaftar di sana dan halaman
    bilangan bulat tidak boleh melampaui ``page_count`` sumber.
    """
    problems = [f"{path}: {message}" for path, message in schema_errors("TheoryRule", rule).items()]
    if problems:
        return problems
    reference = rule["reference"]
    page = reference["page"]
    if isinstance(page, bool):
        problems.append("reference.page: boolean bukan halaman")
    elif isinstance(page, int):
        if page < 1:
            problems.append("reference.page: halaman harus >= 1")
    elif not page.strip():
        problems.append("reference.page: halaman kosong")
    if sources is not None:
        source = sources.get(reference["source_id"])
        if source is None:
            problems.append(f"reference.source_id: sumber {reference['source_id']!r} tidak terdaftar")
        elif isinstance(page, int) and not isinstance(page, bool) and source.get("page_count") is not None \
                and page > source["page_count"]:
            problems.append(f"reference.page: halaman {page} melampaui {source['page_count']} halaman sumber")
    value = rule["value"]
    if isinstance(value, bool):
        problems.append("value: boolean bukan nilai aturan")
    elif isinstance(value, float) and not math.isfinite(value):
        problems.append("value: nilai tak hingga atau NaN")
    elif isinstance(value, str) and not value.strip():
        problems.append("value: kosong")
    try:
        start = parse_date(rule["valid_from"])
        end = rule["valid_to"] and parse_date(rule["valid_to"])
    except ValueError as exc:
        problems.append(f"tanggal tidak sah: {exc}")
    else:
        if end and end < start:
            problems.append("valid_to lebih awal dari valid_from")
    return problems


def validate_rule(rule, sources=None):
    problems = rule_problems(rule, sources)
    if problems:
        raise ValueError(f"TheoryRule {rule.get('rule_id', '?')!r} ditolak: " + "; ".join(problems))
    return rule
