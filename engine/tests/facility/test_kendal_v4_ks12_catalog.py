"""Tes katalog 12 keluarga dan klasifikasi subjenis (KS-12, K01)."""
import json

import pytest

from kendal import contract_v4 as v4
from kendal.facility import FAMILIES, FAMILY_ORDER, SUBTYPES, catalog_summary, classify, subtypes_of
from kendal.facility import catalog


def test_dua_belas_keluarga_sama_dengan_enum_kontrak_v4():
    enum = v4._schema(False)["$defs"]["Family"]["enum"]
    assert list(FAMILY_ORDER) == enum and len(FAMILIES) == 12


def test_tiap_keluarga_punya_subjenis_dan_profil_lengkap():
    for family_id, profile in FAMILIES.items():
        assert subtypes_of(family_id), family_id
        assert profile.demand_unit and profile.first_indicator and profile.multifunction
        assert profile.population_time and profile.target_groups and profile.min_data
    keys = [(s.family_id, s.subtype_id) for s in catalog.ALL_SUBTYPES]
    assert len(keys) == len(set(keys)) == len(SUBTYPES)


def test_ringkasan_katalog_dapat_diserialkan_dan_berstatus_usulan():
    summary = json.loads(json.dumps(catalog_summary()))
    assert summary["status"] == "usulan" and summary["versi"].startswith("katalog-keluarga-")
    assert [f["family_id"] for f in summary["keluarga"]] == list(FAMILY_ORDER)


@pytest.mark.parametrize("category,expected", [
    ("elementary_school", ("pendidikan", "sd_mi")),
    ("muslim_place_of_worship", ("pelayanan_sosial", "masjid_musala")),
    ("place_of_worship", ("pelayanan_sosial", "tempat_ibadah_agama_tidak_diketahui")),
    ("marketplace", ("pasar_rakyat", "pasar")),
    ("fire_station", ("keselamatan", "pos_pemadam")),
    ("park", ("rth", "taman")),
    ("bus_station", ("transportasi", "terminal_bus")),
    ("toilets", ("utilitas", "sanitasi_toilet_umum")),
    ("stadium_arena", ("olahraga", "stadion_gor")),
    ("museum", ("budaya", "museum")),
])
def test_kategori_sumber_dipetakan_ke_keluarga_dan_subjenis(category, expected):
    result = classify(category, None)
    assert (result.family_id, result.subtype_id) == expected and result.basis == "kategori"


def test_tempat_ibadah_masuk_keluarga_sosial():
    for category in ("muslim_place_of_worship", "christian_place_of_worship", "buddhist_place_of_worship",
                     "place_of_worship"):
        assert classify(category).family_id == "pelayanan_sosial"


def test_shelter_bukan_tempat_evakuasi_tanpa_penetapan_eksplisit():
    result = classify("shelter", "Pos 4 Bukaan")
    assert result.subtype_id == "shelter_belum_terverifikasi"
    assert "fungsi_evakuasi_belum_terverifikasi" in result.reason_codes
    assert classify("evacuation_center").subtype_id == "tempat_evakuasi"
    assert catalog.explicit("kebencanaan", "tempat_evakuasi").basis == "eksplisit"


def test_nama_menang_atas_kategori_umum_tetapi_tidak_atas_kategori_spesifik():
    assert classify("hospital", "Puskesmas Weleri").subtype_id == "puskesmas"
    assert classify("hospital", "Puskesmas Pembantu Gemuh 2").subtype_id == "pustu"
    assert classify("education", "TK Kemala Bhayangkari").subtype_id == "paud_tk"
    assert classify("place_of_learning", "SDN 2 Nolokerto").subtype_id == "sd_mi"
    assert classify("religious_organization", "Masjid Plantaran").subtype_id == "masjid_musala"
    # kategori spesifik tidak ditimpa nama
    assert classify("elementary_school", "Puskesmas X").subtype_id == "sd_mi"
    assert classify("muslim_place_of_worship", "Masjid SD Negeri").family_id == "pelayanan_sosial"
    assert classify("government_office", "Balai Desa Cepiring").subtype_id == "kantor_desa_kelurahan"


def test_kategori_tak_dikenal_atau_komersial_di_luar_katalog():
    for category in ("restaurant", "bank_or_credit_union", "gas_station", "grave_yard", "zzz_tidak_ada"):
        assert classify(category, "Warung Makan Sehat") is None
    assert classify(None, None) is None


def test_subjenis_dari_nama_diberi_alasan():
    assert classify(None, "SMP Negeri 1 Boja").reason_codes == ("subtype_dari_nama",)
    assert classify("school", None).reason_codes == ("subtype_tidak_dirinci",)


def test_penetapan_eksplisit_menolak_subjenis_di_luar_katalog():
    with pytest.raises(ValueError):
        catalog.explicit("pendidikan", "universitas_khayal")


def test_praktik_perorangan_dikenali_dari_awalan_nama():
    assert all(catalog.is_personal_practice(n) for n in ("dr. Andi", "Bidan Siti", "Praktek Dokter Umum", "drg. Budi"))
    assert not any(catalog.is_personal_practice(n) for n in ("RSU Dr. H. Soewondo", "Klinik Pratama", "Drainase 4", None))


def test_katalog_tidak_memuat_angka_kapasitas():
    dumped = json.dumps(catalog_summary())
    assert '"value"' not in dumped and "kapasitas_nilai" not in dumped
