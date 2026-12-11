"""Alokasi proporsional dengan sisa terbesar (aritmetika pecahan eksak, tanpa pembulatan mengambang)."""

from fractions import Fraction

QUALITY = "diestimasi"
METHOD = "alokasi_proporsional_proksi"
STATUS = "illustrative"


def alokasikan(total_kecamatan, desa_kecamatan, proksi):
    """Alokasikan penduduk kecamatan ke desa.

    ``total_kecamatan``: {kecamatan_id: jiwa (int)}; ``desa_kecamatan``: {desa_id: kecamatan_id};
    ``proksi``: {desa_id: bobot >= 0 | None}. Mengembalikan ({desa_id: {estimasi, reason_codes}}, {kecamatan_id: info}).

    Aturan: estimasi_i = total x w_i / sum(w) dibulatkan ke jiwa utuh dengan metode sisa terbesar (seri: kode desa
    terkecil) sehingga jumlah desa terisi PERSIS sama dengan total kecamatan. Desa dengan proksi 0 atau tidak ada
    bernilai ``None`` (bukan 0) dengan alasan; total kecamatan tetap utuh pada desa lain. Kecamatan tanpa satu pun
    desa berproksi tidak dapat dialokasikan: semua desanya ``None`` dan totalnya dicatat ``tidak_teralokasi``.
    """
    hasil, info = {}, {}
    per_kec = {}
    for desa, kec in desa_kecamatan.items():
        per_kec.setdefault(kec, []).append(desa)
    for kec in sorted(total_kecamatan):
        total = int(total_kecamatan[kec])
        desas = sorted(per_kec.get(kec, []))
        bobot = {}
        for d in desas:
            w = proksi.get(d)
            if w is None:
                hasil[d] = {"estimasi": None, "reason_codes": ["proksi_tidak_ada"]}
            elif Fraction(w) <= 0:
                hasil[d] = {"estimasi": None, "reason_codes": ["proksi_nol"]}
            else:
                bobot[d] = Fraction(w)
        jumlah = sum(bobot.values(), Fraction(0))
        catatan = []
        if not bobot:
            catatan.append("kecamatan_tanpa_proksi_total_tidak_teralokasi")
            for d in desas:
                hasil[d]["reason_codes"].append("kecamatan_tanpa_proksi")
            info[kec] = {"total": total, "teralokasi": 0, "tidak_teralokasi": total,
                         "desa_terisi": 0, "desa_kosong": len(desas), "catatan": catatan}
            continue
        kuota = {d: total * w / jumlah for d, w in bobot.items()}
        lantai = {d: int(q.numerator // q.denominator) for d, q in kuota.items()}
        sisa = total - sum(lantai.values())
        urut = sorted(bobot, key=lambda d: (-(kuota[d] - lantai[d]), d))
        for d in urut[:sisa]:
            lantai[d] += 1
        for d, nilai in lantai.items():
            hasil[d] = {"estimasi": nilai, "reason_codes": []}
        kosong = len(desas) - len(bobot)
        if kosong:
            catatan.append(f"{kosong}_desa_tanpa_proksi_total_kecamatan_dibagi_ke_desa_lain")
        info[kec] = {"total": total, "teralokasi": sum(lantai.values()), "tidak_teralokasi": 0,
                     "desa_terisi": len(bobot), "desa_kosong": kosong, "catatan": catatan}
    return hasil, info
