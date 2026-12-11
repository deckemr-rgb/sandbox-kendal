"""Pembaca halaman dokumen regulasi (KS-15): PDF lewat pypdf, teks biasa dengan pemisah halaman.

Berkas unduhan tidak tepercaya: hanya dibaca sebagai data (pypdf tidak mengeksekusi isi PDF,
JavaScript dan lampiran tidak disentuh). Halaman dinomori dari 1 menurut urutan di berkas.
PDF terenkripsi atau rusak menghasilkan ``PageReadError``, bukan teks kosong yang menyamar sebagai isi.
Halaman tanpa teks (pindaian tanpa OCR) tetap dilaporkan dengan ``text == ""`` dan masuk
``empty_pages`` supaya kesenjangan OCR terlihat; tidak ada OCR dan tidak ada tebakan.
Teks biasa memakai pemisah halaman form-feed (``\\f``).
"""
from dataclasses import dataclass
from pathlib import Path

MAX_PAGES = 3000
MAX_CHARS_PER_PAGE = 200_000


class PageReadError(ValueError):
    pass


@dataclass(frozen=True)
class DocumentPages:
    pages: tuple
    empty_pages: tuple
    kind: str

    @property
    def page_count(self):
        return len(self.pages)


def _clip(text):
    return (text or "")[:MAX_CHARS_PER_PAGE]


def read_pdf(path):
    from pypdf import PdfReader
    from pypdf.errors import PyPdfError

    try:
        reader = PdfReader(str(path), strict=False)
        if reader.is_encrypted:
            raise PageReadError("pdf_terenkripsi")
        count = len(reader.pages)
        if count > MAX_PAGES:
            raise PageReadError(f"pdf_terlalu_panjang:{count}")
        pages = []
        for index, page in enumerate(reader.pages, start=1):
            try:
                pages.append((index, _clip(page.extract_text())))
            except (PyPdfError, ValueError, KeyError, TypeError, AttributeError) as exc:
                raise PageReadError(f"halaman_{index}_tidak_terbaca:{type(exc).__name__}") from exc
    except PageReadError:
        raise
    except (PyPdfError, OSError, ValueError, KeyError, TypeError, AttributeError, RecursionError) as exc:
        raise PageReadError(f"pdf_tidak_terbaca:{type(exc).__name__}") from exc
    return pages


def read_text(path):
    raw = Path(path).read_bytes()
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise PageReadError("teks_bukan_utf8") from exc
    chunks = text.split("\f")
    if len(chunks) > MAX_PAGES:
        raise PageReadError(f"teks_terlalu_panjang:{len(chunks)}")
    return [(i, _clip(chunk)) for i, chunk in enumerate(chunks, start=1)]


def read_pages(path, content_type=None):
    """``DocumentPages`` dari berkas PDF atau teks (jenis dari isi berkas, bukan hanya nama)."""
    path = Path(path)
    head = path.read_bytes()[:8]
    if head.startswith(b"%PDF"):
        pages, kind = read_pdf(path), "pdf"
    elif (content_type or "").startswith("text/plain") or path.suffix.lower() == ".txt":
        pages, kind = read_text(path), "teks"
    else:
        raise PageReadError("format_tidak_didukung")
    empty = tuple(n for n, text in pages if not text.strip())
    return DocumentPages(tuple(pages), empty, kind)
