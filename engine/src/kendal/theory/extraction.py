"""Ekstraksi usulan aturan dari teks regulasi per halaman (KS-15, K03).

Dua tahap, keduanya mekanis dan tanpa LLM:

1. ``find_statements(pages)`` mencari kalimat normatif berangka: kata modal (paling sedikit,
   paling jauh, minimal, maksimal, sekurang-kurangnya, ...) diikuti angka dan satuan dikenal.
   Hasilnya kutipan apa adanya dengan halamannya; belum menjadi aturan.
2. ``propose_rules(...)`` mengubah kutipan menjadi ``TheoryRule`` berstatus ``usulan`` HANYA bila
   ada ``Mapping`` yang disusun manusia (kata kunci -> keluarga, tingkat, variabel, satuan, jenis)
   yang cocok dan satuan di teks sama dengan satuan pemetaan. Tidak ada konversi satuan, tidak
   ada nilai yang ditebak: kutipan yang tidak cocok pemetaan, pemetaan ganda, angka ambigu,
   atau metadata sumber yang kurang (tanggal berlaku, wilayah) dicatat sebagai ``skipped`` dengan
   alasan. ``approval`` selalu ``usulan``; ``owner`` selalu ``belum_ditetapkan``.

Halaman adalah indeks halaman berkas, mulai dari 1; angka dipetik apa adanya dari teks
(``3 (tiga)`` -> 3, ``1,5`` -> 1.5). Format ribuan Indonesia (``1.000``) dikenali; bentuk
``1.5`` dianggap ambigu dan tidak diusulkan.
"""
from dataclasses import dataclass
import re

from .rules import FAMILIES, PLACEHOLDER_OWNER, rule_problems, slug

UNIT_ALIASES = {
    "km": "km", "kilometer": "km", "m": "m", "meter": "m", "m2": "m²", "m²": "m²",
    "menit": "menit", "jam": "jam", "hari": "hari", "orang": "orang", "jiwa": "jiwa",
    "siswa": "siswa", "peserta didik": "peserta didik", "persen": "%", "%": "%", "ha": "ha",
    "hektare": "ha", "unit": "unit", "buah": "unit", "kursi": "kursi",
    "rombongan belajar": "rombongan belajar", "rombel": "rombongan belajar", "lapak": "lapak",
}
_UNITS = "|".join(sorted((re.escape(u) for u in UNIT_ALIASES), key=len, reverse=True))
_MODAL = (r"paling\s+(?:sedikit|banyak|jauh|dekat|lama|cepat|tinggi|rendah|kecil|besar|luas)"
          r"|sekurang-kurangnya|selambat-lambatnya|setinggi-tingginya|selama-lamanya"
          r"|minimal|maksimal|maksimum|minimum")
_NUMBER = r"\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?"
STATEMENT = re.compile(
    rf"(?P<modal>{_MODAL})\s+(?P<angka>{_NUMBER})(?:\s*\([^)]{{1,40}}\))?\s*(?P<satuan>{_UNITS})(?![A-Za-z0-9²])",
    re.IGNORECASE,
)
_CONTEXT = 220


@dataclass(frozen=True)
class Statement:
    source_id: str
    page: int
    modal: str
    number_text: str
    value: float | int | None
    unit_text: str
    unit: str
    quote: str


@dataclass(frozen=True)
class Mapping:
    """Pemetaan buatan manusia dari kutipan ke indikator. Semua ``keywords`` harus ada di kutipan."""

    mapping_id: str
    family_id: str
    level: str
    variable: str
    unit: str
    kind: str
    keywords: tuple
    modal: str | None = None

    def __post_init__(self):
        if self.family_id not in FAMILIES:
            raise ValueError(f"keluarga tidak dikenal: {self.family_id}")
        if self.kind not in ("hard", "preference"):
            raise ValueError("kind harus hard atau preference")
        if not self.keywords:
            raise ValueError("pemetaan tanpa kata kunci terlalu longgar")


def parse_number(text):
    """Angka dari teks Indonesia, atau ``None`` bila ambigu."""
    if re.fullmatch(r"\d{1,3}(?:\.\d{3})+(?:,\d+)?", text):
        text = text.replace(".", "").replace(",", ".")
    elif "." in text and "," not in text:
        return None
    else:
        text = text.replace(",", ".")
    value = float(text)
    return int(value) if value.is_integer() and "." not in text else value


def _quote(text, start, end):
    left = max(text.rfind(". ", 0, start), text.rfind("\n\n", 0, start))
    left = left + 2 if left != -1 and start - left < _CONTEXT else max(0, start - _CONTEXT // 2)
    right = text.find(". ", end)
    right = right + 1 if right != -1 and right - end < _CONTEXT else min(len(text), end + _CONTEXT // 2)
    return " ".join(text[left:right].split())


def find_statements(source_id, pages):
    """Kalimat normatif berangka dari ``pages``: iterabel ``(nomor_halaman, teks)``."""
    found = []
    for number, text in pages:
        for match in STATEMENT.finditer(text or ""):
            unit_text = match["satuan"].casefold()
            found.append(Statement(
                source_id=source_id, page=number, modal=" ".join(match["modal"].casefold().split()),
                number_text=match["angka"], value=parse_number(match["angka"]), unit_text=unit_text,
                unit=UNIT_ALIASES[unit_text], quote=_quote(text, match.start(), match.end())))
    return found


def propose_rules(statements, mappings, *, region_scope, valid_from, version="usulan-1",
                  valid_to=None, sources=None):
    """Ubah ``statements`` menjadi usulan aturan. Mengembalikan ``(rules, skipped)``.

    ``region_scope`` dan ``valid_from`` berasal dari metadata sumber yang dibaca; bila kosong
    seluruh kutipan dilewati dengan alasan ``metadata_sumber_kurang`` (tidak ada tanggal karangan).
    """
    rules, skipped, counters = [], [], {}
    for st in statements:
        def skip(reason):
            skipped.append({"source_id": st.source_id, "page": st.page, "quote": st.quote, "reason": reason})
        if not region_scope or not valid_from:
            skip("metadata_sumber_kurang")
            continue
        if st.value is None:
            skip("angka_ambigu")
            continue
        hits = [m for m in mappings
                if all(k.casefold() in st.quote.casefold() for k in m.keywords)
                and (m.modal is None or m.modal.casefold() == st.modal)]
        if not hits:
            skip("tanpa_pemetaan")
            continue
        if len(hits) > 1:
            skip("pemetaan_ganda:" + ",".join(sorted(m.mapping_id for m in hits)))
            continue
        mapping = hits[0]
        if mapping.unit != st.unit:
            skip(f"satuan_berbeda:{st.unit}_vs_{mapping.unit}")
            continue
        key = (st.source_id, st.page, mapping.mapping_id)
        counters[key] = counters.get(key, 0) + 1
        rule = {
            "rule_id": f"{st.source_id}:h{st.page}:{slug(mapping.mapping_id)}:{counters[key]}",
            "family_id": mapping.family_id, "level": mapping.level,
            "concept": f"[{st.modal}] {st.quote}"[:600],
            "reference": {"source_id": st.source_id, "page": st.page},
            "variable": mapping.variable, "unit": mapping.unit, "region_scope": region_scope,
            "valid_from": valid_from, "valid_to": valid_to, "kind": mapping.kind, "value": st.value,
            "owner": PLACEHOLDER_OWNER, "version": version, "approval": "usulan",
        }
        problems = rule_problems(rule, sources)
        if problems:
            skip("aturan_tidak_sah:" + "; ".join(problems))
            continue
        rules.append(rule)
    return rules, skipped
