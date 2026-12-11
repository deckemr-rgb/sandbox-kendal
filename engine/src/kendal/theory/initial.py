"""Katalog awal KS-15: 12 keluarga, semua kosong dengan alasan.

Keadaan pada 2026-12-11: tidak ada dokumen regulasi atau standar yang dapat dibaca. Repo tidak
memuat teks regulasi; pengambilan langsung ditolak klien KS-10 (kontak User-Agent belum
ditetapkan pemilik; ``peraturan.bpk.go.id`` berstatus ``perlu_keputusan_pemilik``). Karena itu
tidak satu pun ``TheoryRule`` dibuat: angka standar tidak diambil dari ingatan.

``jenis_dokumen_dicari`` hanya menyebut JENIS dokumen yang perlu dibaca penelaah. Nomor, tahun
dan isi sengaja tidak dicantumkan karena belum dibaca; itu bukan rujukan.
"""
from .catalog import empty_catalog, write_catalog

VERSION = "katalog-teori-0.1-usulan"
REASON = ("Belum ada sumber yang dapat dibaca: repo tidak memuat teks regulasi dan pengambilan "
          "langsung ditolak klien KS-10 (kontak User-Agent belum ditetapkan; peraturan.bpk.go.id "
          "perlu_keputusan_pemilik). Aturan tidak dibuat dari ingatan.")

_RTRW = "RTRW Kabupaten Kendal dan perubahannya (zonasi, kawasan rawan bencana, pola ruang)"
_SPM = "Standar Pelayanan Minimal daerah kabupaten/kota (peraturan pemerintah dan peraturan menteri turunannya)"

DOCUMENTS = {
    "pendidikan": [_SPM + ", bidang pendidikan", "Standar sarana dan prasarana pendidikan (peraturan menteri)"],
    "kesehatan": [_SPM + ", bidang kesehatan", "Standar teknis fasilitas pelayanan kesehatan dasar (peraturan menteri kesehatan)"],
    "pasar_rakyat": ["Pedoman atau standar nasional pasar rakyat (kementerian perdagangan, SNI)", _RTRW],
    "pemerintahan": ["Pedoman pelayanan publik dan mal pelayanan publik (kementerian PAN-RB)"],
    "pelayanan_sosial": [_SPM + ", bidang sosial", "Standar pelayanan lembaga kesejahteraan sosial lanjut usia"],
    "budaya": ["Pedoman sarana prasarana kebudayaan (belum diketahui dokumen yang berlaku)"],
    "olahraga": ["Standar prasarana dan sarana olahraga (kementerian pemuda dan olahraga)"],
    "keselamatan": [_SPM + ", bidang ketenteraman, ketertiban umum dan pelindungan masyarakat termasuk kebakaran",
                    "Standar pos pemadam kebakaran dan waktu tanggap"],
    "kebencanaan": [_SPM + ", bagian bencana", "Pedoman tempat evakuasi sementara dan akhir (BNPB)", _RTRW],
    "transportasi": ["Standar pelayanan minimal angkutan, terminal dan halte (kementerian perhubungan)"],
    "utilitas": [_SPM + ", bidang pekerjaan umum (air minum, sanitasi)", "Standar teknis air minum, sanitasi dan persampahan (SNI, peraturan menteri PU)"],
    "rth": ["Pedoman penyediaan dan pemanfaatan ruang terbuka hijau (kementerian PU dan ATR/BPN)", _RTRW],
}


def build():
    notes = {family: (REASON, docs) for family, docs in DOCUMENTS.items()}
    catalog = empty_catalog(VERSION, notes)
    catalog["gaps"] = [
        {"kode": "TIDAK_ADA_SUMBER_TERBACA", "uraian": REASON},
        {"kode": "ALAMAT_BELUM_DIBACA",
         "uraian": "Empat alamat kandidat dari pencarian web (lihat contracts/kendal/sumber/regulasi.manifest.json) "
                   "belum dibaca; tiga berada di domain di luar allowlist."},
        {"kode": "STANDAR_TEKNIS_SEKTOR_TANPA_ALAMAT",
         "uraian": "Standar teknis sektor (SNI, peraturan menteri) belum memiliki alamat kandidat; dicari penelaah."},
    ]
    return catalog


def write(path=None):
    catalog = build()
    return write_catalog(catalog, *( [path] if path else [] ))
