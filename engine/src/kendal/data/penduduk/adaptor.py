"""Adaptor masukan ``kendal.access``: demand per desa dari estimasi penduduk (KS-31 memanggil ini)."""

from .alokasi import METHOD, QUALITY, STATUS


def zones_demand_dari_penduduk(zones, county_total, populasi):
    """Seperti ``kendal.access.adapter.zone_demand`` tetapi kunci distribusinya penduduk desa hasil KS-16.

    ``zones``: daftar {zone_id,...} (kode desa); ``county_total``: hasil ``county_target_population`` (kabupaten);
    ``populasi``: dokumen ``load_desa_population()``. D_i = target kabupaten x estimasi_i / jumlah estimasi.
    Desa tanpa estimasi (proksi 0/tidak ada) -> ``demand`` None, ``missing_input`` dengan alasan, BUKAN 0.
    Semua nilai berlabel ``status=illustrative``, ``quality=diestimasi``, ``method=alokasi_proporsional_proksi``.
    Mengembalikan {zone_id: {demand, status, quality, method, reason_codes}}; pemanggil hanya memasukkan zona
    ``demand is not None`` ke ``kendal.access.core`` (zona kosong dilaporkan terpisah).
    """
    if county_total.get("status") != "computed":
        return {z["zone_id"]: {"demand": None, "status": "missing_input",
                               "reason_codes": county_total.get("reason_codes", ["penduduk_sasaran_tidak_ada"])}
                for z in zones}
    estimasi = {d["desa_id"]: d for d in populasi["desa"]}
    jumlah = sum(d["estimasi_jiwa"] or 0 for d in estimasi.values() if d["desa_id"] in {z["zone_id"] for z in zones})
    keluar = {}
    for z in zones:
        d = estimasi.get(z["zone_id"])
        if d is None or d["estimasi_jiwa"] is None or jumlah <= 0:
            alasan = ["desa_tidak_ada_di_snapshot_penduduk"] if d is None else list(d["reason_codes"]) or ["estimasi_kosong"]
            keluar[z["zone_id"]] = {"demand": None, "status": "missing_input", "reason_codes": alasan}
        else:
            keluar[z["zone_id"]] = {"demand": county_total["value"] * d["estimasi_jiwa"] / jumlah, "status": STATUS,
                                    "quality": QUALITY, "method": METHOD,
                                    "reason_codes": ["distribusi_dari_proksi_bangunan_osm", "estimasi_bukan_data_resmi"]}
    return keluar
