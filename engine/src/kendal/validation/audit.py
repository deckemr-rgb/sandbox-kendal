"""Protokol audit lapangan 15 zona (K18): perencanaan sampel bertingkat, lembar isian, dan penilaian hasil.

Audit dikerjakan MANUSIA. Modul ini tidak menghasilkan temuan; tanpa isian lapangan semua kelompok berstatus
``belum_teruji``. Bila ada isian, modul hanya menghitung cakupan empiris interval, galat rute dan bias per kelompok.
"""
import csv
import io
from collections import defaultdict

TIPE = ("pesisir", "dataran", "perbukitan")
KEPADATAN = ("tinggi", "sedang", "rendah")
MINIMUM_ZONA = 15
LEMBAR_KOLOM = ("zona_id", "tipe", "kepadatan", "auditor", "tanggal_audit", "fasilitas_id", "mode_perjalanan",
                "interval_bawah", "interval_atas", "nilai_teramati", "menit_rute_model", "menit_rute_teramati",
                "kapasitas_model", "kapasitas_teramati", "bukti_foto_atau_catatan", "catatan")


def rencana_zona(kandidat, minimum=MINIMUM_ZONA):
    """Pilih zona: sedikitnya 1 per sel (tipe x kepadatan) yang terisi, sisanya bergilir dari sel terbesar."""
    sah, dikeluarkan = [], {}
    for z in kandidat:
        if z.get("tipe") in TIPE and z.get("kepadatan") in KEPADATAN and z.get("zona_id"):
            sah.append(z)
        else:
            dikeluarkan[str(z.get("zona_id", "?"))] = "tipe_atau_kepadatan_tidak_sah"
    sel = defaultdict(list)
    for z in sorted(sah, key=lambda z: z["zona_id"]):
        sel[(z["tipe"], z["kepadatan"])].append(z)
    if len(sah) < minimum:
        return {"status": "missing_input", "reason_codes": ["zona_kandidat_kurang_dari_minimum"],
                "jumlah_kandidat_sah": len(sah), "minimum": minimum, "dikeluarkan": dikeluarkan}
    terpilih = [zonas[0] for _, zonas in sorted(sel.items())]
    sisa = {k: v[1:] for k, v in sel.items()}
    while len(terpilih) < minimum:
        k = max(sorted(sisa), key=lambda key: len(sisa[key]))
        terpilih.append(sisa[k].pop(0))
    per_sel = defaultdict(int)
    for z in terpilih:
        per_sel[f"{z['tipe']}|{z['kepadatan']}"] += 1
    return {"status": "ok", "minimum": minimum, "zona": [z["zona_id"] for z in terpilih],
            "per_sel": dict(sorted(per_sel.items())), "sel_terisi": len(sel),
            "sel_tidak_terisi": [f"{t}|{d}" for t in TIPE for d in KEPADATAN if (t, d) not in sel],
            "dikeluarkan": dikeluarkan}


def lembar_isian_csv(zona_ids, tipe_kepadatan):
    """Lembar isian kosong: satu baris per zona; kolom teramati dibiarkan kosong untuk auditor."""
    out = io.StringIO()
    w = csv.writer(out, lineterminator="\n")
    w.writerow(LEMBAR_KOLOM)
    for zid in zona_ids:
        tipe, kepadatan = tipe_kepadatan[zid]
        w.writerow([zid, tipe, kepadatan] + [""] * (len(LEMBAR_KOLOM) - 3))
    return out.getvalue()


def _angka(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def nilai_audit(isian, target_nominal=None, minimum_per_kelompok=1):
    """Cakupan empiris, galat rute (MAE menit) dan bias (model - teramati) per kelompok tipe x kepadatan.

    Baris tanpa ``nilai_teramati`` dianggap belum diisi. Kelompok dengan n < ``minimum_per_kelompok`` (atau tanpa
    isian) berstatus ``belum_teruji`` dan rekomendasinya dibatasi. Tak ada ambang kelulusan yang dikarang.
    """
    kelompok = {f"{t}|{d}": [] for t in TIPE for d in KEPADATAN}
    for baris in isian:
        if _angka(baris.get("nilai_teramati")) is None:
            continue
        kelompok.setdefault(f"{baris.get('tipe')}|{baris.get('kepadatan')}", []).append(baris)
    hasil, total = {}, []
    for nama, baris in sorted(kelompok.items()):
        if len(baris) < max(1, minimum_per_kelompok):
            hasil[nama] = {"status": "belum_teruji", "n": len(baris), "rekomendasi": "dibatasi"}
            continue
        total.extend(baris)
        hasil[nama] = {"status": "teruji", "n": len(baris), **_ringkas(baris)}
    out = {"kelompok": hasil, "n_terisi": len(total), "target_nominal": target_nominal}
    out["keseluruhan"] = _ringkas(total) if total else {"status": "belum_teruji"}
    out["status"] = "menunggu_audit_manusia" if not total else "dinilai"
    return out


def _ringkas(baris):
    dalam = [1 for b in baris if (_angka(b.get("interval_bawah")) is not None and _angka(b.get("interval_atas")) is not None
                                   and _angka(b["interval_bawah"]) <= _angka(b["nilai_teramati"]) <= _angka(b["interval_atas"]))]
    punya_interval = [b for b in baris if _angka(b.get("interval_bawah")) is not None and _angka(b.get("interval_atas")) is not None]
    selisih = [_angka(b["menit_rute_model"]) - _angka(b["menit_rute_teramati"]) for b in baris
               if _angka(b.get("menit_rute_model")) is not None and _angka(b.get("menit_rute_teramati")) is not None]
    return {"cakupan_empiris": (len(dalam) / len(punya_interval)) if punya_interval else None,
            "n_interval": len(punya_interval),
            "galat_rute_mae_menit": (sum(abs(s) for s in selisih) / len(selisih)) if selisih else None,
            "bias_rute_menit": (sum(selisih) / len(selisih)) if selisih else None, "n_rute": len(selisih)}
