"""Pembangkit dokumen uji SINTETIS berlabel (PDF/DOCX) untuk tes impor. Bukan dari sumber nyata; tidak dipakai di produksi.

``build_pdf(pages)``: pages = daftar halaman, tiap halaman daftar baris teks (latin-1). ``build_docx(blocks)``: blocks =
daftar item: str (paragraf), ``("tabel", [[sel, ...], ...])`` atau ``"<PAGEBREAK>"``.
"""
import io
import zipfile
from xml.sax.saxutils import escape

LABEL = "DOKUMEN SINTETIS UNTUK TES - BUKAN PROPOSAL NYATA"
PAGEBREAK = "<PAGEBREAK>"


def build_pdf(pages):
    def pdf_text(text):
        return text.encode("latin-1", "replace").decode("latin-1").replace("\\", "\\\\").replace("(", "\\(") \
            .replace(")", "\\)")

    objects = {}
    page_ids = []
    next_id = 4
    for lines in pages:
        stream = "BT /F1 10 Tf 12 TL 40 800 Td " + " T* ".join(f"({pdf_text(line)}) Tj" for line in lines) + " ET"
        objects[next_id] = f"<< /Length {len(stream.encode('latin-1'))} >>\nstream\n{stream}\nendstream"
        objects[next_id + 1] = (f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents {next_id} 0 R "
                                "/Resources << /Font << /F1 3 0 R >> >> >>")
        page_ids.append(next_id + 1)
        next_id += 2
    objects[1] = "<< /Type /Catalog /Pages 2 0 R >>"
    objects[2] = f"<< /Type /Pages /Kids [{' '.join(f'{i} 0 R' for i in page_ids)}] /Count {len(page_ids)} >>"
    objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"
    out = bytearray(b"%PDF-1.4\n")
    offsets = {}
    for number in sorted(objects):
        offsets[number] = len(out)
        out += f"{number} 0 obj\n{objects[number]}\nendobj\n".encode("latin-1")
    start = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
    for number in sorted(objects):
        out += f"{offsets[number]:010d} 00000 n \n".encode()
    out += f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{start}\n%%EOF\n".encode()
    return bytes(out)


def _para(text):
    if text == PAGEBREAK:
        return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'
    return f'<w:p><w:r><w:t xml:space="preserve">{escape(text)}</w:t></w:r></w:p>'


def build_docx(blocks):
    body = []
    for block in blocks:
        if isinstance(block, str):
            body.append(_para(block))
        else:
            rows = "".join("<w:tr>" + "".join(f"<w:tc>{_para(cell)}</w:tc>" for cell in row) + "</w:tr>"
                           for row in block[1])
            body.append(f"<w:tbl>{rows}</w:tbl>")
    document = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
                + "".join(body) + "</w:body></w:document>")
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("[Content_Types].xml",
                         '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/'
                         'content-types"><Default Extension="xml" ContentType="application/xml"/><Override '
                         'PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.'
                         'wordprocessingml.document.main+xml"/></Types>')
        archive.writestr("word/document.xml", document)
    return buffer.getvalue()
