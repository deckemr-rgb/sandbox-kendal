"""Ablasi tiga tingkat informasi (K18) pada fixture SINTETIS berlabel: uji mekanisme saja, bukan bukti kinerja.

Tingkat: 0 tanpa rute dan kapasitas; 1 dengan rute; 2 dengan rute dan kapasitas. Parameter dipasang hanya pada
pemisahan latih; galat dihitung pada pemisahan uji. Hasil negatif (tingkat lebih kaya tidak lebih baik) dilaporkan.
"""
import math
import random

LABEL = "sintetis"
TINGKAT = ("tanpa_rute_kapasitas", "dengan_rute", "dengan_rute_kapasitas")


def bangun_fixture(seed=20261211, n=40, skala_rute=18.0, derau=0.05):
    """Dunia sintetis: layanan terpakai = min(penduduk*laju*exp(-menit/skala)*derau, kapasitas)."""
    rng = random.Random(seed)
    zona = []
    for i in range(n):
        penduduk = rng.randint(2000, 12000)
        menit = rng.uniform(2, 45)
        kapasitas = rng.randint(150, 900)
        permintaan = penduduk * 0.12 * math.exp(-menit / skala_rute)
        nyata = min(permintaan * (1 + rng.uniform(-derau, derau)), kapasitas)
        zona.append({"zona": f"sintetis-{i:03d}", "penduduk": penduduk, "menit": round(menit, 2),
                     "kapasitas": kapasitas, "terlayani": round(nyata, 3)})
    return {"label": LABEL, "seed": seed, "skala_rute_sebenarnya": skala_rute, "zona": zona}


def _mae(prediksi, zona):
    return sum(abs(prediksi(z) - z["terlayani"]) for z in zona) / len(zona)


def _pasang(latih):
    laju0 = sum(z["terlayani"] for z in latih) / sum(z["penduduk"] for z in latih)
    terbaik = None
    for skala in [s / 2 for s in range(4, 121)]:
        for laju in [r / 100 for r in range(1, 41)]:
            err = _mae(lambda z: z["penduduk"] * laju * math.exp(-z["menit"] / skala), latih)
            if terbaik is None or err < terbaik[0]:
                terbaik = (err, skala, laju)
    return laju0, terbaik[1], terbaik[2]


def jalankan_ablasi(fixture=None):
    fixture = fixture or bangun_fixture()
    zona = fixture["zona"]
    pisah = len(zona) * 3 // 5
    latih, uji = zona[:pisah], zona[pisah:]
    laju0, skala, laju = _pasang(latih)
    model = {
        TINGKAT[0]: lambda z: z["penduduk"] * laju0,
        TINGKAT[1]: lambda z: z["penduduk"] * laju * math.exp(-z["menit"] / skala),
        TINGKAT[2]: lambda z: min(z["penduduk"] * laju * math.exp(-z["menit"] / skala), z["kapasitas"]),
    }
    mae = {nama: round(_mae(fn, uji), 4) for nama, fn in model.items()}
    urutan = list(TINGKAT)
    catatan = []
    for lebih_kaya, lebih_miskin in zip(urutan[1:], urutan[:-1]):
        if mae[lebih_kaya] >= mae[lebih_miskin]:
            catatan.append(f"hasil_negatif:{lebih_kaya}_tidak_lebih_baik_dari_{lebih_miskin}")
    return {"label": fixture["label"], "evidence_status": "illustrative", "tujuan": "uji_mekanisme_saja",
            "n_latih": len(latih), "n_uji": len(uji), "mae_uji": mae,
            "parameter_terpasang_pada_latih": {"laju_tanpa_rute": round(laju0, 4), "skala_menit": skala, "laju": laju},
            "hasil_negatif": catatan,
            "pernyataan": "Fixture sintetis; angka ini menguji mekanisme ablasi dan bukan bukti kinerja pada data Kendal."}
