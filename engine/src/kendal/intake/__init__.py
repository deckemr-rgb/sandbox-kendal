"""Impor proposal dengan halaman asal (KS-34, K09). Metode: docs/methods/kendal-v2-intake.md.

Antarmuka: ``run(context)`` (tanda tangan beku), ``extract`` (byte berkas -> ProposalImportResponse + catatan),
``confirm`` (konfirmasi manusia -> draf), ``ExtractionError`` (422), ``ReadError`` (berkas rusak/besar/tak cocok).
Parser deterministik; bantuan model bahasa hanya titik ekstensi mati (``language_model``).
"""
from ..contract import module_result
from .extract import EXTRACTOR_VERSION, FIELDS, ExtractionError, confirm, extract, extract_lines
from .readers import CONTENT_TYPES, MAX_FILE_BYTES, ReadError


def run(context=None):
    """context: {"content": bytes, "content_type": str, "filename": str, "use_language_model": bool}."""
    context = context or {}
    if not context.get("content"):
        return module_result((), {"status": "missing_input", "reason_codes": ["berkas_tidak_ada"],
                                  "entry": "kendal.intake.run"}, ())
    try:
        response, internal = extract(context["content"], context.get("content_type", ""),
                                     context.get("filename", ""),
                                     use_language_model=bool(context.get("use_language_model")))
    except ReadError as error:
        return module_result((), {"status": "missing_input", "reason_codes": [error.code]}, ())
    return module_result((), {"status": "ok", "import": response, "notes": internal["notes"]}, ())


__all__ = ["CONTENT_TYPES", "EXTRACTOR_VERSION", "FIELDS", "MAX_FILE_BYTES", "ExtractionError", "ReadError",
           "confirm", "extract", "extract_lines", "run"]
