"""Titik ekstensi tipis untuk bantuan model bahasa pada TAHAP IMPOR saja. MATI secara bawaan.

Tidak ada pemanggilan LLM di modul ini. ``apply`` hanya memanggil fungsi yang disuntikkan eksplisit oleh pemanggil
dan hanya bila ``use_language_model`` benar serta ``SANDBOX_INTAKE_LLM=1``; tanpa keduanya tidak terjadi apa pun.
Saran harus berkutip yang benar-benar ada pada dokumen, lolos aturan deterministik yang sama, hanya mengisi field yang
masih kosong, dan tetap ``needs_confirmation``. Mesin hitung tidak pernah mengimpor modul ini.
"""
import os

from . import rules

ENV_FLAG = "SANDBOX_INTAKE_LLM"
SUGGESTION_CONFIDENCE = 0.8


def enabled():
    return os.environ.get(ENV_FLAG) == "1"


def apply(lines, out, model_fn, limit, make_field):
    """Isi field kosong dari saran ``model_fn(lines, kosong) -> [{field, text, quote}]``. -> status teks."""
    if model_fn is None or not enabled():
        return "nonaktif"
    from .extract import FIELDS
    empty = [name for name in FIELDS if name not in out or out[name]["value"] is None]
    corpus = {line.text for line in lines}
    used = 0
    for suggestion in model_fn(list(lines), empty) or []:
        name, quote = suggestion.get("field"), suggestion.get("quote", "")
        if name not in empty or not any(quote and quote in text for text in corpus):
            continue
        line = next(line for line in lines if quote in line.text)
        parsed = FIELDS[name]["interpret"](str(suggestion.get("text", quote)), None)
        if not parsed.ok:
            continue
        parsed.confidence = max(SUGGESTION_CONFIDENCE, limit)
        parsed.reasons = ["saran_model_bahasa"]
        out[name] = make_field(name, parsed, line, rules.mask_pii(quote)[:200], limit)
        used += 1
    return f"aktif:{used}"
