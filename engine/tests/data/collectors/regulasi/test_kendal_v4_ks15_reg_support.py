"""Pembantu tes kolektor regulasi KS-15 (tanpa tes). Semua dokumen di sini SINTETIS.

Teks sintetis diberi penanda jelas dan bukan kutipan regulasi nyata; angka di dalamnya hanya
untuk menguji mekanisme (mis. "paling jauh 7 km") dan tidak boleh dipakai sebagai standar.
"""
import json

SYNTHETIC_HOST = "dokumen.example.invalid"
TEST_CONTACT = "uji@example.invalid"
BANNER = "DOKUMEN SINTETIS UNTUK UJI KS-15 - BUKAN REGULASI"


def _esc(text):
    return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def make_pdf(page_texts):
    """PDF minimal (Helvetica, satu baris teks per halaman) dari ``page_texts``; offset xref dihitung."""
    objects = {}
    n = len(page_texts)
    kids = " ".join(f"{3 + 2 * i} 0 R" for i in range(n))
    objects[1] = "<< /Type /Catalog /Pages 2 0 R >>"
    objects[2] = f"<< /Type /Pages /Kids [{kids}] /Count {n} >>"
    font = 3 + 2 * n
    for i, text in enumerate(page_texts):
        page, content = 3 + 2 * i, 4 + 2 * i
        objects[page] = (f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
                         f"/Resources << /Font << /F1 {font} 0 R >> >> /Contents {content} 0 R >>")
        stream = f"BT /F1 11 Tf 40 700 Td ({_esc(text)}) Tj ET"
        objects[content] = f"<< /Length {len(stream)} >>\nstream\n{stream}\nendstream"
    objects[font] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"
    out = bytearray(b"%PDF-1.4\n")
    offsets = {}
    for number in sorted(objects):
        offsets[number] = len(out)
        out += f"{number} 0 obj\n{objects[number]}\nendobj\n".encode("latin-1")
    xref = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
    for number in sorted(objects):
        out += f"{offsets[number]:010d} 00000 n \n".encode()
    out += f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    return bytes(out)


SYNTH_PAGES = [
    f"{BANNER}. Halaman satu hanya pendahuluan tanpa angka normatif.",
    f"{BANNER}. Pasal uji: jarak ke sekolah dasar uji paling jauh 7 km dari permukiman.",
    f"{BANNER}. Pasal uji: luas lahan sekolah dasar uji minimal 2.000 m2 per sekolah.",
]


def write_allowlist(path, hosts=(SYNTHETIC_HOST,), *, contact=TEST_CONTACT, mode="boleh_ambil_setelah_persetujuan",
                    approved_by=None):
    document = {"version": "uji", "approved_by": approved_by, "approved_at": None,
                "user_agent": {"project": "SandboxKendalCollector/1.0", "contact": contact},
                "domains": [{"host": h, "include_subdomains": False, "proposed_mode": mode} for h in hosts]}
    path.write_text(json.dumps(document), encoding="utf-8")
    return path
