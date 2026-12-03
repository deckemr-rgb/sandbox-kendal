"""Conditional policy checks derived from the engine's evidence and finance results."""

from decimal import Decimal


def _rule(dimension, status, reason, conditions, responsible_party, monitoring):
    return dict(dimension=dimension, status=status, reason=reason, conditions=conditions,
                responsible_party=responsible_party, monitoring=monitoring)


def policy(summary):
    npv = summary["fnpv"]["value"]
    gap = summary["funding_gap"]["value"]
    if npv is None:
        status = "missing_input"
        reason = "NPV belum terukur."
    elif Decimal(npv) < 0:
        status = "blocked"
        reason = "NPV inkremental di bawah nol pada diskonto riil yang dimasukkan."
    elif gap is None:
        status = "missing_input"
        reason = "Kelangsungan kas belum dapat diuji."
    elif Decimal(gap) > 0:
        status = "conditional"
        reason = f"Kas defisit puncak pada {summary['funding_gap_year']['value']}."
    else:
        status = "conditional"
        reason = "NPV mencapai ambang nol dan tanggal pendanaan menutup kebutuhan pada simulasi."
    return [
        _rule("financial", status, reason,
              ["Gunakan NPV ≥ 0 dan gap kas = 0 sebagai ambang analitis skenario.",
               "Konfirmasi nilai, tanggal dan kepastian pencairan komitmen sebelum belanja."],
              "Pengusul dan pengelola pendanaan Pemda", ["Saldo kas tahunan", "Realisasi CAPEX", "Pencairan"]),
        _rule("social", "conditional", "Pekerjaan dicatat dalam FTE-tahun dan FTE. Profil penerima memerlukan bukti agregat.",
              ["Verifikasi jam kerja, komuter dan keterjangkauan rekrutmen lokal."],
              "Pengusul dan dinas ketenagakerjaan", ["Jam kerja", "FTE operasi", "Rekrutmen Kendal"]),
        _rule("economy", "conditional", "Nilai tambah bersih membandingkan kegiatan proyek dan penggunaan dana alternatif.",
              ["Konfirmasi aktivitas yang berlanjut, perpindahan kegiatan dan estimasi alternatif anggaran.",
               "Pastikan nilai tambah langsung mengecualikan nilai tambah pemasok."],
              "Pengusul dan perencana pembangunan Pemda", ["Nilai tambah langsung", "Nilai tambah alternatif publik"]),
        _rule("environment", "missing_input", "Paparan banjir, air, habitat dan warga memerlukan penilaian tapak.",
              ["Verifikasi faktor inventaris dan biaya mitigasi.",
               "Lengkapi data tapak, kajian paparan, dan bukti pembiayaan mitigasi."],
              "Pengusul dan dinas lingkungan hidup", ["Emisi dalam batas inventaris", "Penggunaan lahan", "Debit dan mutu air"]),
        _rule("spillover", "conditional", "Distribusi pemasok memakai proksi jarak lurus.",
              ["Audit lokasi dan nilai faktur pemasok Kendal. Efek rumah tangga memerlukan model tersendiri."],
              "Pengusul dan pengelola pengadaan", ["Belanja pemasok Kendal", "Nilai tambah pemasok", "Kebocoran"]),
        _rule("data", "missing_input", "Riwayat berizin yang sebanding dan data penerima manfaat belum tersedia.",
              ["Tetapkan sumber, izin, tahun rilis, satuan dan tingkat agregasi yang aman."],
              "Pengelola data Pemda dan pengusul", ["Cakupan bukti", "Umur data", "Ketersediaan seri berizin"]),
    ]
