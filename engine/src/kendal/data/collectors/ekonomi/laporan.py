"""Ringkasan hasil kolektor ekonomi (KS-14): kandidat proyek, pemetaan sektor, penolakan.

Catatan desain
--------------
Semua fungsi menerima ``RunResult`` dari ``run_collector`` dan hanya menghitung dari rekaman
nyata. Tidak ada angka yang diisi: bila sektor IRIO belum terkumpul, pemetaan berstatus
``tidak_dapat_diperiksa`` dan hasil makro ``ditunda``.
"""

from collections import Counter

from . import proyek, sektor


def rekaman(hasil, jenis):
    """Daftar ``values`` semua rekaman berjenis ``jenis`` pada ``RunResult``."""
    return [r.values for tugas in hasil.results for r in tugas.records if r.kind == jenis]


def semua_kandidat(hasil):
    return rekaman(hasil, "proyek_kandidat")


def ringkas_penolakan(hasil):
    """Jumlah rekaman ``ditolak`` per kode alasan dan jumlah ``catatan_format`` per alasan."""
    ditolak = Counter(v["kode"] for v in rekaman(hasil, "ditolak"))
    format_ = Counter(v["alasan"] for v in rekaman(hasil, "catatan_format"))
    return {"ditolak": dict(sorted(ditolak.items())), "catatan_format": dict(sorted(format_.items()))}


def periksa_pemetaan_hasil(hasil):
    """Pemetaan sektor PDRB (ADHK terbaru) ke sektor IRIO yang terkumpul."""
    baris = [v for v in rekaman(hasil, "pdrb_sektor") if v.get("dasar_harga") == "konstan"]
    sektor_pdrb, dasar_pdrb = [], None
    if baris:
        tahun = max(v["tahun"] for v in baris)
        terbaru = [v for v in baris if v["tahun"] == tahun]
        sektor_pdrb = sorted({(v["sektor_kode"], v["sektor_nama"]) for v in terbaru})
        dasar_pdrb = (terbaru[0]["dasar_harga"], terbaru[0]["tahun_harga"])
    daftar = rekaman(hasil, "irio_sektor")
    sektor_irio = sorted({(v["kode"], v["nama"]) for v in daftar}, key=lambda x: (str(x[0]), x[1]))
    transaksi = {(v["dasar_harga"], v["tahun_harga"]) for v in rekaman(hasil, "irio_transaksi")}
    dasar_irio = next(iter(transaksi)) if len(transaksi) == 1 else None
    tingkat = (daftar[0].get("tingkat") if daftar else None) or "provinsi"
    return sektor.periksa_pemetaan(sektor_pdrb, sektor_irio, dasar_harga_pdrb=dasar_pdrb,
                                   dasar_harga_irio=dasar_irio, tingkat_irio=tingkat)


def ringkas_hasil(hasil):
    """Ringkasan terstruktur untuk bukti: jumlah rekaman, kandidat, penolakan, pemetaan, kesenjangan."""
    jenis = Counter(r.kind for tugas in hasil.results for r in tugas.records)
    kandidat = semua_kandidat(hasil)
    return {
        "jumlah_rekaman_per_jenis": dict(sorted(jenis.items())),
        "kandidat": proyek.ringkas_kandidat(kandidat),
        "kandidat_rinci": [
            {"id": k["id_kandidat"], "nama": k["nama"], "lokasi": k["lokasi"], "fase": k["fase"],
             "tahun_anggaran": k["tahun_anggaran"], "anggaran": k["anggaran"]["nilai"],
             "realisasi": k["realisasi"]["nilai"], "tahun_harga": k["realisasi"]["tahun_harga"],
             "penyedia": k["penyedia"], "k18": proyek.kelayakan_k18(k)[1]} for k in kandidat],
        "penolakan": ringkas_penolakan(hasil),
        "pemetaan_sektor": periksa_pemetaan_hasil(hasil),
        "ringkasan_manifes": hasil.manifest["ringkasan"],
        "kesenjangan": [{"tugas": g["tugas"], "status": g["status"], "alasan": g["alasan"]}
                        for g in hasil.manifest["kesenjangan"]],
    }
