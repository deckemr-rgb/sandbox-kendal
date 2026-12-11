"""Daftar sumber regulasi yang direncanakan (KS-15).

Semua alamat di ``PLANNED`` ditemukan lewat pencarian web pada 2026-12-11 (hanya judul dan
URL hasil pencarian). Isinya BELUM dibaca: nomor, judul dan tahun adalah milik hasil pencarian
dan belum diverifikasi terhadap dokumen. Tidak satu pun diambil karena klien KS-10 menolak
pengambilan langsung (kontak User-Agent belum ditetapkan) dan tiga dari empat berada di domain
di luar allowlist atau berstatus perlu keputusan pemilik. Entri ini ada supaya kesenjangannya
tercatat di manifes, bukan sebagai rujukan aturan.
"""
from dataclasses import dataclass


@dataclass(frozen=True)
class RegulasiSource:
    source_id: str
    url: str
    title: str
    publisher: str
    filename: str
    families: tuple = ()
    region_scope: str | None = None
    valid_from: str | None = None
    geography_id: str = "33.24"
    synthetic: bool = False
    requested_data: str = ""
    note: str = ""


PLANNED = (
    RegulasiSource(
        source_id="kandidat-pp-spm-2018", filename="kandidat-pp-spm-2018.pdf",
        url="https://www.kemhan.go.id/itjen/wp-content/uploads/2018/10/pp2-2018bt.pdf",
        title="Judul hasil pencarian: pp2-2018bt (diduga Peraturan Pemerintah tentang Standar Pelayanan Minimal)",
        publisher="Kementerian Pertahanan (salinan hosting hasil pencarian)",
        requested_data="Teks PP tentang Standar Pelayanan Minimal (versi resmi) untuk ekstraksi SPM per urusan",
        note="Alamat dari pencarian web, belum dibaca."),
    RegulasiSource(
        source_id="kandidat-permendagri-spm-2021", filename="kandidat-permendagri-spm-2021.pdf",
        url="https://peraturan.go.id/files/bn1419-2021.pdf",
        title="Judul hasil pencarian: bn1419-2021 (diduga Berita Negara Permendagri penerapan SPM)",
        publisher="peraturan.go.id (hasil pencarian)",
        requested_data="Teks Permendagri penerapan SPM (lampiran jenis dan mutu layanan dasar)",
        note="Alamat dari pencarian web, belum dibaca."),
    RegulasiSource(
        source_id="kandidat-permenkes-2024-006", filename="kandidat-permenkes-2024-006.pdf",
        url="https://jdih.kemkes.go.id/common/dokumen/2024permenkes006.pdf",
        title="Judul hasil pencarian: 2024permenkes006 (diduga standar teknis SPM bidang kesehatan)",
        publisher="JDIH Kementerian Kesehatan (hasil pencarian)", families=("kesehatan",),
        requested_data="Teks Permenkes standar teknis pemenuhan mutu pelayanan dasar SPM kesehatan",
        note="Alamat dari pencarian web, belum dibaca."),
    RegulasiSource(
        source_id="kandidat-perda-kendal-rtrw-2020", filename="kandidat-perda-kendal-rtrw-2020.pdf",
        url="https://peraturan.bpk.go.id/Download/142719/PERDA%20NOMOR%201%20TAHUN%202020.pdf",
        title="Judul hasil pencarian: PERDA NOMOR 1 TAHUN 2020 (diduga perubahan Perda RTRW Kabupaten Kendal)",
        publisher="peraturan.bpk.go.id (hasil pencarian)",
        families=("rth", "kebencanaan", "utilitas", "transportasi"), region_scope="Kabupaten Kendal",
        requested_data="Teks Perda RTRW Kabupaten Kendal berikut lampiran (pola ruang, kawasan rawan bencana)",
        note="Alamat dari pencarian web, belum dibaca. Keluarga terkait hanyalah dugaan."),
)
