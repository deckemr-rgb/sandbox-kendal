"""Pembaca berkas proposal: PDF (pypdf), DOCX (zipfile + XML), formulir JSON/CSV. Tidak mengeksekusi isi berkas.

Keluaran seragam: daftar ``Line`` (halaman asal, lokasi, teks). Tabel menjadi baris "sel | sel".
Berkas rusak, terenkripsi, tanpa teks atau terlalu besar menaikkan ``ReadError`` dengan kode alasan.
"""
import csv
import io
import json
import re
import zipfile
from dataclasses import dataclass
from xml.etree.ElementTree import ParseError

from defusedxml import DefusedXmlException
from defusedxml.ElementTree import fromstring as safe_fromstring

MAX_FILE_BYTES = 5 * 1024 * 1024
MAX_PDF_PAGES = 300
MAX_XML_BYTES = 20 * 1024 * 1024
MAX_LINES = 20000

PDF = "application/pdf"
DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
JSON_FORM = "application/json"
CONTENT_TYPES = (PDF, DOCX, JSON_FORM)

_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


class ReadError(ValueError):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True)
class Line:
    page: "int | None"
    loc: str
    text: str


def _clean(text):
    text = text.replace(" ", " ").replace("\t", "  ").replace("\r", "")
    text = re.sub(r"\s{2,}", " | ", text.strip())
    text = re.sub(r"([:=])\s*\|\s*", r"\1 ", text)
    return text.strip(" |") if text.strip(" |") else ""


def read_pdf(data):
    try:
        from pypdf import PdfReader
        reader = PdfReader(io.BytesIO(data), strict=False)
        if reader.is_encrypted:
            raise ReadError("pdf_terenkripsi", "PDF terenkripsi tidak dapat dibaca.")
        total = len(reader.pages)
        if total > MAX_PDF_PAGES:
            raise ReadError("terlalu_banyak_halaman", f"PDF melebihi {MAX_PDF_PAGES} halaman.")
        lines = []
        for number, page in enumerate(reader.pages, start=1):
            for index, raw in enumerate((page.extract_text() or "").splitlines(), start=1):
                text = _clean(raw)
                if text:
                    lines.append(Line(number, f"halaman {number} baris {index}", text))
            if len(lines) > MAX_LINES:
                raise ReadError("terlalu_banyak_baris", "Dokumen terlalu panjang.")
    except ReadError:
        raise
    except Exception as error:  # pypdf menaikkan banyak jenis galat untuk berkas rusak
        raise ReadError("berkas_rusak", f"PDF rusak atau tidak dapat dibaca ({type(error).__name__}).") from None
    if not lines:
        raise ReadError("tanpa_teks", "PDF tidak memuat teks yang dapat dibaca (mungkin pindaian).")
    return lines


def _paragraph(element, state):
    """Teks satu paragraf; ``state['page']`` bertambah pada pemisah halaman. Mengembalikan (halaman awal, teks)."""
    pieces, first = [], None
    if element.find(f"{_W}pPr/{_W}pageBreakBefore") is not None:
        state["page"] += 1
        state["known"] = True
    for node in element.iter():
        tag = node.tag
        if tag == f"{_W}t":
            if first is None and (node.text or "").strip():
                first = state["page"]
            pieces.append(node.text or "")
        elif tag == f"{_W}tab":
            pieces.append("  ")
        elif tag == f"{_W}lastRenderedPageBreak" or (tag == f"{_W}br" and node.get(f"{_W}type") == "page"):
            state["page"] += 1
            state["known"] = True
    return (first if first is not None else state["page"]), "".join(pieces)


def _require_plain_utf8(xml):
    """Tolak BOM UTF-16/32, byte NUL awal, atau deklarasi encoding selain utf-8 (penyelundup DOCTYPE lintas encoding)."""
    head = xml[:200]
    if head.startswith((b"\xff\xfe", b"\xfe\xff", b"\x00\x00\xfe\xff")) or b"\x00" in head:
        raise ReadError("xml_berbahaya", "DOCX memakai encoding XML yang ditolak.")
    declared = re.match(rb"\s*(?:\xef\xbb\xbf)?<\?xml[^>]*?encoding\s*=\s*[\"']([^\"']+)[\"']", head)
    if declared and declared.group(1).lower() not in (b"utf-8", b"utf8"):
        raise ReadError("xml_berbahaya", "DOCX memakai encoding XML yang ditolak.")
    if b"<!DOCTYPE" in xml or b"<!ENTITY" in xml:
        raise ReadError("xml_berbahaya", "DOCX memuat deklarasi XML yang ditolak.")


def read_docx(data):
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
        info = archive.getinfo("word/document.xml")
        if info.file_size > MAX_XML_BYTES:
            raise ReadError("terlalu_besar", "Isi DOCX terlalu besar setelah dibuka.")
        xml = archive.read("word/document.xml")
        _require_plain_utf8(xml)
        try:
            body = safe_fromstring(xml, forbid_dtd=True, forbid_entities=True, forbid_external=True).find(f"{_W}body")
        except DefusedXmlException:
            raise ReadError("xml_berbahaya", "DOCX memuat deklarasi XML yang ditolak.") from None
        except ParseError:
            raise ReadError("berkas_rusak", "XML DOCX tidak sah.") from None
        if body is None:
            raise ReadError("berkas_rusak", "DOCX tanpa isi dokumen.")
        state = {"page": 1, "known": False}
        raw, table_no = [], 0
        for child in body:
            if child.tag == f"{_W}p":
                page, text = _paragraph(child, state)
                raw.append((page, f"paragraf {len(raw) + 1}", text))
            elif child.tag == f"{_W}tbl":
                table_no += 1
                for row_no, row in enumerate(child.iter(f"{_W}tr"), start=1):
                    cells, page = [], state["page"]
                    for cell in row.findall(f"{_W}tc"):
                        parts = []
                        for paragraph in cell.iter(f"{_W}p"):
                            page, text = _paragraph(paragraph, state)
                            parts.append(text.strip())
                        cells.append(" ".join(part for part in parts if part))
                    raw.append((page, f"tabel {table_no} baris {row_no}", " | ".join(cells)))
            if len(raw) > MAX_LINES:
                raise ReadError("terlalu_banyak_baris", "Dokumen terlalu panjang.")
    except ReadError:
        raise
    except Exception as error:
        raise ReadError("berkas_rusak", f"DOCX rusak atau bukan paket Word ({type(error).__name__}).") from None
    lines = [Line(page if state["known"] else None, loc, _clean(text)) for page, loc, text in raw if _clean(text)]
    if not lines:
        raise ReadError("tanpa_teks", "DOCX tidak memuat teks.")
    return lines


def _flatten(value, key=""):
    if isinstance(value, dict):
        nested = {"nilai", "value"} & set(value)
        if nested:
            unit = value.get("satuan", value.get("unit"))
            amount = value.get("nilai", value.get("value"))
            yield key, f"{amount} {unit}" if unit else str(amount)
            return
        for name, item in value.items():
            yield from _flatten(item, str(name))
    elif isinstance(value, list):
        for item in value:
            yield from _flatten(item, key)
    elif value is not None and not isinstance(value, bool):
        yield key, str(value)


def read_json_form(data):
    try:
        document = json.loads(data.decode("utf-8-sig"))
    except (UnicodeDecodeError, ValueError):
        raise ReadError("berkas_rusak", "Formulir JSON tidak sah.") from None
    lines = [Line(None, f"kunci {key}", _clean(f"{key.replace('_', ' ')}: {value}"))
             for key, value in _flatten(document) if key]
    if not lines:
        raise ReadError("tanpa_teks", "Formulir JSON kosong.")
    return lines


def read_csv_form(data):
    try:
        rows = list(csv.reader(io.StringIO(data.decode("utf-8-sig")), delimiter=_sniff(data)))
    except (UnicodeDecodeError, csv.Error):
        raise ReadError("berkas_rusak", "Formulir CSV tidak sah.") from None
    lines = []
    for number, row in enumerate(rows, start=1):
        cells = [cell.strip() for cell in row if cell.strip()]
        if len(cells) >= 2:
            head = cells[0].replace("_", " ")
            lines.append(Line(None, f"baris {number}", _clean(f"{head}: " + " | ".join(cells[1:]))))
    if not lines:
        raise ReadError("tanpa_teks", "Formulir CSV kosong.")
    return lines


def _sniff(data):
    head = data[:2000].decode("utf-8-sig", "replace")
    return ";" if head.count(";") > head.count(",") else ","


def read_bytes(data, content_type, filename=""):
    """Pilih pembaca dari tipe isi yang dinyatakan; magic byte diperiksa agar tipe tak bisa dipalsukan."""
    if len(data) > MAX_FILE_BYTES:
        raise ReadError("terlalu_besar", f"Berkas melebihi {MAX_FILE_BYTES // 1024 // 1024} MiB.")
    if not data:
        raise ReadError("berkas_kosong", "Berkas kosong.")
    if content_type == PDF:
        if not data.lstrip()[:5] == b"%PDF-":
            raise ReadError("tipe_tidak_cocok", "Isi berkas bukan PDF.")
        return read_pdf(data)
    if content_type == DOCX:
        if data[:2] != b"PK":
            raise ReadError("tipe_tidak_cocok", "Isi berkas bukan DOCX.")
        return read_docx(data)
    if content_type == JSON_FORM:
        if filename.lower().endswith(".csv"):
            return read_csv_form(data)
        return read_json_form(data)
    raise ReadError("tipe_tidak_didukung", "Jenis berkas tidak didukung.")
