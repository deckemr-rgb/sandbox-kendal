from collections import Counter
import json
from types import SimpleNamespace

import pytest

from kendal.contract import validate
from kendal.data.collectors import (
    HttpClient, Status, dump_manifest, load_manifest, personal_columns, run_collector,
)
from kendal.data.collectors.http import ALLOWED_MODES, DEFAULT_ALLOWLIST, Allowlist
from kendal.data.collectors.ekonomi import EkonomiCollector, ringkas_hasil
from kendal.data.collectors.ekonomi.kolektor import AKAR_REPO
from kendal.data.collectors.ekonomi.laporan import rekaman as ambil_rekaman
from kendal.data.collectors.ekonomi.sumber_jauh import TUGAS_JAUH
from test_kendal_v4_ks14_support import (
    FakeClock, Site, buat_paket_bps, hosts_uji, no_network, pasang_rekaman, tugas_uji, write_allowlist,  # noqa: F401
)

pytestmark = pytest.mark.usefixtures("no_network")

MANIFES_REPO = AKAR_REPO / "contracts" / "kendal" / "sumber" / "ekonomi.manifest.json"


@pytest.fixture
def env(tmp_path):
    clock = FakeClock()
    site = pasang_rekaman(Site(clock))
    data = tmp_path / "data"
    allowlist = write_allowlist(tmp_path / "allowlist.json", hosts_uji())
    paket = buat_paket_bps(tmp_path / "paket")

    def jalan(*, transport=None, **kunci):
        # pii_gate=False: fixture berisi data pribadi untuk menguji lapis kedua (normalize); gerbang klien diuji di test_kendal_v4_ks10_rev_privasi.py
        klien = HttpClient(data, transport=transport or site.transport, clock=clock.now, sleep=clock.sleep,
                           allowlist_path=kunci.pop("allowlist", allowlist), pii_gate=False)
        kolektor = EkonomiCollector(klien, paket_bps=kunci.pop("paket_bps", paket.parent),
                                    tugas_jauh=kunci.pop("tugas_jauh", tugas_uji()))
        with klien:
            return run_collector(kolektor, manifest_path=kunci.pop("manifest", tmp_path / "keluar" / "ekonomi.json"),
                                 clock=clock.now)

    return SimpleNamespace(clock=clock, site=site, data=data, allowlist=allowlist, paket=paket, jalan=jalan,
                           tmp=tmp_path, manifest=tmp_path / "keluar" / "ekonomi.json")


def tugas(hasil, nama):
    return next(r for r in hasil.results if r.task.filename == nama)


def jenis(hasil, nama):
    return Counter(r.kind for r in tugas(hasil, nama).records)


def kode_ditolak(hasil, nama):
    return Counter(r.values["kode"] for r in tugas(hasil, nama).records if r.kind == "ditolak")


# -- rencana --------------------------------------------------------------------------------------


def test_rencana_nama_berkas_unik_dan_lengkap(env):
    kolektor = EkonomiCollector(None, paket_bps=env.paket.parent)
    rencana = kolektor.plan()
    nama = [t.filename for t in rencana]
    assert len(nama) == len(set(nama))
    assert {"dda.pdf", "ikk.pdf", "sektor_adhk-2025.json", "port-actuals-audit-2026-12-06.json",
            "port-calibration-v1.json"} <= set(nama)
    assert {t.filename for t in TUGAS_JAUH} <= set(nama)
    assert all(t.group == "ekonomi" for t in rencana)
    assert all("belum dijalankan" in t.requested_data or t.params.get("jenis") in ("paket_bps", "register_repo")
               for t in rencana)


def test_nama_berkas_ganda_ditolak(env):
    ganda = tugas_uji() + [tugas_uji()[0]]
    with pytest.raises(ValueError, match="unik"):
        EkonomiCollector(None, paket_bps=env.paket.parent, tugas_jauh=ganda).plan()


# -- rekaman sintetis -------------------------------------------------------------------------------


def test_semua_rekaman_sintetis_diambil_dan_diproses(env):
    hasil = env.jalan()
    remote = [t.filename for t in tugas_uji()]
    assert {tugas(hasil, n).artifact.status for n in remote} == {Status.DIAMBIL}
    assert hasil.manifest["ringkasan"]["jumlah_kesenjangan"] == 0
    assert hasil.manifest["ringkasan"]["jumlah_berkas"] == len(hasil.results)


def test_jumlah_rekaman_per_berkas(env):
    hasil = env.jalan()
    assert jenis(hasil, "djpk-apbd-kendal.csv") == {"apbd_anggaran": 2, "apbd_realisasi": 1, "ditolak": 5}
    assert jenis(hasil, "sirup-paket-kendal.json") == {
        "paket_pengadaan": 4, "realisasi_paket": 3, "proyek_kandidat": 2, "bukan_kandidat": 2, "ditolak": 6}
    assert jenis(hasil, "inaproc-paket-kendal.json") == {"paket_pengadaan": 1, "realisasi_paket": 1,
                                                          "proyek_kandidat": 1}
    assert jenis(hasil, "lpse-kendal-paket.html") == {"paket_pengadaan": 1, "realisasi_paket": 1,
                                                       "proyek_kandidat": 1, "ditolak": 1}
    assert jenis(hasil, "bps-irio-2016.csv") == {"irio_sektor": 2, "irio_transaksi": 1, "ditolak": 2}
    assert jenis(hasil, "umk-kendal.csv") == {"upah_minimum": 1, "ditolak": 1}


def test_nilai_tanpa_unit_atau_tahun_harga_ditolak_di_seluruh_pipeline(env):
    hasil = env.jalan()
    assert kode_ditolak(hasil, "djpk-apbd-kendal.csv") == {
        "unit_hilang": 2, "tahun_harga_hilang": 2, "wilayah_bukan_kendal": 1}
    assert kode_ditolak(hasil, "sirup-paket-kendal.json") == {
        "unit_hilang": 2, "tahun_harga_hilang": 1, "pii_nilai_ponsel": 1, "pii_nilai_nik": 1, "pii_nilai_email": 1}
    assert kode_ditolak(hasil, "bps-irio-2016.csv") == {"unit_hilang": 1, "tahun_harga_hilang": 1}
    assert kode_ditolak(hasil, "lpse-kendal-paket.html") == {"angka_ambigu": 1}
    assert kode_ditolak(hasil, "umk-kendal.csv") == {"nilai_hilang": 1}
    # satu pun nilai uang yang lolos membawa satuan baku, tahun harga dan dasar harga
    for r in (r for t in hasil.results for r in t.records if "tahun_harga" in r.values):
        if r.values["satuan"] == "rupiah":
            assert isinstance(r.values["tahun_harga"], int) and r.values["dasar_harga"] in ("berlaku", "konstan")
            assert r.values["satuan_asal"]


def test_nilai_yang_lolos_dikonversi_tepat(env):
    hasil = env.jalan()
    apbd = [r.values for r in tugas(hasil, "djpk-apbd-kendal.csv").records if r.kind.startswith("apbd")]
    nilai = {(v["status_anggaran"], v["pos"]): v["nilai"] for v in apbd}
    assert nilai[("anggaran", "Belanja modal uji")] == "400000000000"
    assert nilai[("realisasi", "Belanja modal uji")] == "350000000000"
    assert nilai[("anggaran", "PAD uji")] == "500000000000"  # 500.000.000 ribu rupiah
    assert all(v["tahun_harga"] == 2024 and v["dasar_harga"] == "berlaku" for v in apbd)
    sirup = [r.values for r in tugas(hasil, "sirup-paket-kendal.json").records if r.kind == "realisasi_paket"]
    assert sorted(v["nilai"] for v in sirup) == ["1450000000", "2400000000", "59000000"]


def test_irio_dan_umk_membawa_status_turunan(env):
    hasil = env.jalan()
    irio = tugas(hasil, "bps-irio-2016.csv")
    assert all(r.reason_codes == ("irio_bukan_tingkat_kabupaten", "turunan_kendal_diestimasi")
               for r in irio.records if r.kind in ("irio_sektor", "irio_transaksi"))
    assert all(r.values["status_data_kendal"] == "diestimasi" for r in irio.records if r.kind != "ditolak")
    umk = next(r for r in tugas(hasil, "umk-kendal.csv").records if r.kind == "upah_minimum")
    assert (umk.values["nilai"], umk.values["tahun_harga"], umk.values["per"]) == ("3000000", 2027, "bulan")


# -- data pribadi ---------------------------------------------------------------------------------------


def test_data_pribadi_tidak_masuk_rekaman(env):
    hasil = env.jalan()
    semua = json.dumps([r.values for t in hasil.results for r in t.records], ensure_ascii=False, default=str)
    for jejak in ("3324011234567891", "3324011234567890", "081234500001", "081234567890", "example.invalid",
                  "Budi Santoso", "BUDI SANTOSO"):
        assert jejak not in semua
    kunci = {k for t in hasil.results for r in t.records for k in r.values}
    assert personal_columns(kunci, context="fasilitas") == {}
    assert hasil.manifest["kolom_pribadi_dibuang"] == []
    assert "3324011234567890" not in dump_manifest(hasil.manifest).decode("utf-8")


def test_penyedia_perorangan_disamarkan_badan_usaha_disimpan(env):
    hasil = env.jalan()
    kandidat = {r.values["kode"]: r for r in tugas(hasil, "sirup-paket-kendal.json").records
                if r.kind == "proyek_kandidat"}
    assert kandidat["90002"].values["penyedia"] is None
    assert kandidat["90002"].values["penyedia_jenis"] == "perorangan_disamarkan"
    assert kandidat["90001"].values["penyedia"] == "CV Karya Uji"
    paket = next(r for r in tugas(hasil, "sirup-paket-kendal.json").records
                 if r.kind == "paket_pengadaan" and r.values["kode"] == "90002")
    assert "penyedia_perorangan_disamarkan" in paket.reason_codes


# -- kandidat proyek ------------------------------------------------------------------------------------


def test_kandidat_dihitung_dari_data_tanpa_padding(env):
    hasil = env.jalan()
    ringkas = ringkas_hasil(hasil)["kandidat"]
    # 4 dari rekaman sintetis (90001, 90002, I-1, L-1) + 1 dari register pelabuhan (operasi 2023)
    assert ringkas["jumlah_kandidat"] == 5
    assert ringkas["memenuhi_k18"] == 2  # hanya 90001 dan I-1 memiliki data pra-proyek bersumber
    assert ringkas["kekurangan_k18"] == 4
    assert ringkas["alasan_tidak_memenuhi"] == {"data_pra_proyek_tidak_ada": 3, "kegiatan_rutin_bukan_intervensi": 1}
    bukan = [r.values["kekurangan"] for r in tugas(hasil, "sirup-paket-kendal.json").records
             if r.kind == "bukan_kandidat"]
    assert bukan == [["nilai_tidak_sah"], ["lokasi_hilang"]]


def test_paket_tanpa_realisasi_bukan_kandidat(env):
    hasil = env.jalan()
    kode = {v["kode"] for v in ambil_rekaman(hasil, "proyek_kandidat")}
    assert "90005" not in kode and "90003" not in kode


# -- idempotensi dan perubahan sumber -------------------------------------------------------------------------


def test_ulang_tanpa_perubahan_manifes_sama_dan_berkas_tidak_ditulis_ulang(env):
    pertama = env.jalan()
    isi_pertama = env.manifest.read_bytes()
    berkas = sorted(str(p.relative_to(env.data)) for p in (env.data / "mentah").rglob("*") if p.is_file())
    permintaan = len(env.site.data_requests())
    kedua = env.jalan()
    assert env.manifest.read_bytes() == isi_pertama
    assert kedua.manifest_changed is False and kedua.diff is not None and not kedua.diff.berbeda
    assert dump_manifest(kedua.manifest) == dump_manifest(pertama.manifest)
    assert sorted(str(p.relative_to(env.data)) for p in (env.data / "mentah").rglob("*") if p.is_file()) == berkas
    for nama in (t.filename for t in tugas_uji()):
        assert tugas(kedua, nama).artifact.status == Status.TIDAK_BERUBAH
    assert len(env.site.data_requests()) == permintaan + len(tugas_uji())  # permintaan ulang, tanpa berkas baru


def test_sumber_berubah_menghasilkan_snapshot_baru(env):
    env.jalan()
    isi = json.loads(env.site.routes["/uji/sirup.json"](None).content)
    isi["data"].append({"kode_rup": "90010", "nama_paket": "Paket baru uji", "pagu": "10000000",
                        "satuan": "rupiah", "tahun_anggaran": 2024, "lokasi": "Uji", "tahap": "tender"})
    env.site.body("/uji/sirup.json", json.dumps(isi).encode("utf-8"))
    env.clock.advance(86400)
    hasil = env.jalan()
    assert hasil.diff.berbeda and hasil.diff.snapshot_baru
    assert any(c["kolom"] == "sha256" and c["nama"] == "sirup-paket-kendal.json" for c in hasil.diff.berubah)
    assert hasil.manifest_changed is True
    assert tugas(hasil, "sirup-paket-kendal.json").artifact.status == Status.DIAMBIL
    assert jenis(hasil, "sirup-paket-kendal.json")["paket_pengadaan"] == 5


# -- pembatasan sumber ------------------------------------------------------------------------------------------


def test_robots_melarang_tercatat_sebagai_kesenjangan_tanpa_unduhan(env):
    env.site.robots("User-agent: *\nDisallow: /uji/sirup.json\n")
    hasil = env.jalan()
    sirup = tugas(hasil, "sirup-paket-kendal.json")
    assert sirup.artifact.status == Status.DILARANG_ROBOTS and sirup.records == ()
    assert "/uji/sirup.json" not in [r[1] for r in env.site.data_requests()]
    celah = {g["tugas"]: g for g in hasil.manifest["kesenjangan"]}
    assert set(celah) == {"sirup-paket-kendal.json"}
    assert "daftar proyek historis berrealisasi belum terkumpul" in celah["sirup-paket-kendal.json"]["jenis_data_diminta"]
    assert tugas(hasil, "inaproc-paket-kendal.json").artifact.status == Status.DIAMBIL


def test_halaman_perlu_akun_tidak_diproses(env):
    env.site.body("/uji/lpse.html", b"masuk", status=403)
    hasil = env.jalan()
    assert tugas(hasil, "lpse-kendal-paket.html").artifact.status == Status.PERLU_AKUN
    assert {g["status"] for g in hasil.manifest["kesenjangan"]} == {"perlu_akun"}


def test_bentuk_tidak_sesuai_menjadi_catatan_format_bukan_galat(env):
    env.site.body("/uji/sirup.json", b"<html><body>bukan json</body></html>")
    env.site.body("/uji/apbd.csv", b"kolom_lain\nx\n")
    env.site.body("/uji/inaproc.json", json.dumps({"data": []}).encode("utf-8"))
    hasil = env.jalan()
    assert [r.values["alasan"] for r in tugas(hasil, "sirup-paket-kendal.json").records] == ["isi_tidak_sesuai_bentuk"]
    assert [r.values["alasan"] for r in tugas(hasil, "djpk-apbd-kendal.csv").records] == ["kolom_wajib_tidak_ada"]
    assert [r.values["alasan"] for r in tugas(hasil, "inaproc-paket-kendal.json").records] == ["tidak_ada_baris"]


# -- gerbang allowlist KS-10 ------------------------------------------------------------------------------------------


def test_allowlist_asli_menahan_domain_belum_diputuskan(env):
    """Perilaku mengikuti ``allowlist.json`` yang berlaku, bukan nilai yang dipaku."""
    daftar = Allowlist.load(DEFAULT_ALLOWLIST)
    assert daftar.error is None
    env.site.body("/", b"<html>\n<body>halaman beranda</body>\n</html>\n")
    for tugas_asli in TUGAS_JAUH:
        env.site.body("/" + tugas_asli.url.split("/", 3)[3], b"<html>\n<body>halaman beranda</body>\n</html>\n")
    klien = HttpClient(env.data, transport=env.site.transport, clock=env.clock.now, sleep=env.clock.sleep)
    with klien:
        hasil = run_collector(EkonomiCollector(klien, paket_bps=env.paket.parent), clock=env.clock.now)
    for tugas_asli in TUGAS_JAUH:
        host = tugas_asli.url.split("/")[2]
        entri = daftar.match(host)
        status = tugas(hasil, tugas_asli.filename).artifact.status
        if entri is None:
            assert status == Status.DOMAIN_TIDAK_DIIZINKAN, host
        elif entri.get("proposed_mode") not in ALLOWED_MODES:
            assert status == Status.DOMAIN_DITAHAN, host
        else:
            assert status not in (Status.DOMAIN_TIDAK_DIIZINKAN, Status.DOMAIN_DITAHAN), host
    diminta = {r[0] for r in env.site.requests}
    diizinkan = {t.url.split("/")[2] for t in TUGAS_JAUH
                 if (e := daftar.match(t.url.split("/")[2])) and e.get("proposed_mode") in ALLOWED_MODES}
    assert diminta <= diizinkan


def test_pengambilan_langsung_ditolak_tanpa_kontak_dan_tanpa_jaringan(env, tmp_path):
    tanpa_kontak = write_allowlist(tmp_path / "tanpa-kontak.json", hosts_uji(), contact=None, approved_by="pemilik uji")
    klien = HttpClient(env.data, allowlist_path=tanpa_kontak)
    kolektor = EkonomiCollector(klien, paket_bps=env.paket.parent, tugas_jauh=tugas_uji())
    with klien:
        hasil = run_collector(kolektor, manifest_path=env.manifest)
    remote = {t.filename for t in tugas_uji()}
    assert {tugas(hasil, n).artifact.status for n in remote} == {Status.KONTAK_BELUM_DITETAPKAN}
    assert {g["tugas"] for g in hasil.manifest["kesenjangan"]} == remote
    assert all("belum dijalankan" in g["jenis_data_diminta"] for g in hasil.manifest["kesenjangan"])
    assert all(g["status"] == "kontak_belum_ditetapkan" for g in hasil.manifest["kesenjangan"])
    # sumber lokal tetap diproses tanpa jaringan
    assert tugas(hasil, "dda.pdf").artifact.status == Status.DIAMBIL


def test_pengambilan_langsung_ditolak_bila_allowlist_belum_disetujui(env, tmp_path):
    draf = write_allowlist(tmp_path / "draf.json", hosts_uji(), approved_by=None)
    klien = HttpClient(env.data, allowlist_path=draf)
    with klien:
        hasil = run_collector(EkonomiCollector(klien, paket_bps=env.paket.parent, tugas_jauh=tugas_uji()))
    assert {g["status"] for g in hasil.manifest["kesenjangan"]} == {"allowlist_belum_disetujui"}


# -- paket BPS lokal ---------------------------------------------------------------------------------------------


def test_paket_bps_lokal_dibaca_tanpa_jaringan_dengan_hash_dan_atribusi(env):
    hasil = env.jalan()
    dda = tugas(hasil, "dda.pdf")
    assert dda.artifact.status == Status.DIAMBIL and dda.artifact.detail == "paket_lokal_hasil_bps:9001"
    assert dda.artifact.accessed_at == "2026-12-07T21:29:16Z"  # 2026-12-08 04:29 +07 dalam UTC
    sumber = dda.source_record
    validate("SourceRecord", sumber)
    assert sumber["evidence_class"] == "observation" and sumber["verification_status"] == "unverified"
    assert sumber["geography_id"] == "33.24" and sumber["release_date"] == "2026-02-27"
    assert sumber["license"].startswith("tidak_diketahui")
    assert dda.attribution["perlakuan_lisensi"] == "referensi_saja"
    assert {"judul", "tanggal_akses", "penulis", "tautan"} <= set(dda.attribution)
    assert dda.artifact.sha256 == sumber["sha256"]


def test_nilai_paket_bps_memiliki_unit_dan_tahun_harga(env):
    hasil = env.jalan()
    dda = {(r.kind, r.values.get("pos") or r.values.get("komponen") or r.values.get("sektor_kode")): r
           for r in tugas(hasil, "dda.pdf").records if r.kind != "ditolak"}
    belanja = dda[("apbd_realisasi", "Belanja modal")]
    assert (belanja.values["nilai"], belanja.values["tahun_harga"], belanja.values["dasar_harga"]) == (
        "305971196000", 2024, "berlaku")
    assert belanja.reason_codes == ("tahun_harga_diturunkan_dari_tahun_observasi",)
    assert dda[("apbd_realisasi", "Total")].values["agregat"] is True
    pekerja = dda[("pekerja_sektor", "M,N")]
    assert (pekerja.values["nilai"], pekerja.values["satuan"], pekerja.values["tahun_harga"]) == ("1234", "jiwa", None)
    assert ("pola_belanja_rumah_tangga", "Total") in dda
    # baris tanpa satuan ditolak, bukan diisi
    assert kode_ditolak(hasil, "dda.pdf") == {"unit_hilang": 1}


def test_pdrb_sektor_konstan_membawa_tahun_dasar_dan_kode_gabungan(env):
    hasil = env.jalan()
    baris = {r.values["sektor_kode"]: r.values for r in tugas(hasil, "sektor_adhk-2025.json").records
             if r.kind == "pdrb_sektor"}
    assert set(baris) == {"A", "M,N"}
    assert baris["M,N"]["sektor_nama"] == "Jasa Perusahaan"
    assert (baris["A"]["dasar_harga"], baris["A"]["tahun_harga"], baris["A"]["nilai"]) == (
        "konstan", 2010, "6841050000000")
    total = next(r.values for r in tugas(hasil, "sektor_adhk-2025.json").records if r.kind == "pdrb_total")
    assert total["agregat"] is True and total["nilai"] == "40192080000000"


def test_ikk_membawa_acuan_berbeda_antartahun(env):
    ikk = tugas(env.jalan(), "ikk.pdf").records[0]
    assert ikk.values["acuan"] == "Surabaya" and ikk.values["satuan"] == "indeks"
    assert ikk.reason_codes == ("acuan_berbeda_antartahun",)


def test_pemetaan_sektor_hasil_nyata_ditunda_selama_irio_belum_terkumpul(env):
    hasil = env.jalan(tugas_jauh=[])
    peta = ringkas_hasil(hasil)["pemetaan_sektor"]
    assert peta["status"] == "tidak_dapat_diperiksa" and peta["hasil_makro"] == "ditunda"
    assert peta["status_data_kendal"] == "diestimasi"
    assert peta["dasar_harga_pdrb"] == ("konstan", 2010)


def test_pemetaan_sektor_dari_irio_sintetis_tidak_cocok_dengan_pdrb(env):
    peta = ringkas_hasil(env.jalan())["pemetaan_sektor"]
    assert peta["status"] == "tidak_cocok" and peta["hasil_makro"] == "ditunda"
    assert {"jumlah_sektor_berbeda", "dasar_harga_berbeda", "tahun_dasar_berbeda"} <= set(peta["ketidakcocokan"])
    assert [p["pdrb"]["kode"] for p in peta["pemetaan"]] == ["A"]


def test_paket_bps_dengan_berkas_diubah_ditolak(env):
    (env.paket / "raw" / "dda.pdf").write_bytes(b"diubah")
    hasil = env.jalan()
    dda = tugas(hasil, "dda.pdf")
    assert dda.artifact.status == Status.GAGAL and "checksum" in dda.artifact.detail
    assert "lokal-bps-dda" in {g["tugas"] for g in hasil.manifest["kesenjangan"]}
    assert tugas(hasil, "ikk.pdf").artifact.status == Status.DIAMBIL


def test_paket_bps_dengan_observasi_diubah_ditolak_seluruhnya(env):
    with (env.paket / "observasi.csv").open("ab") as berkas:
        berkas.write(b"\n")
    hasil = env.jalan()
    tugas_bps = tugas(hasil, "paket-bps-kendal")
    assert tugas_bps.artifact.status == Status.GAGAL and "checksum" in tugas_bps.artifact.detail
    assert tugas(hasil, "djpk-apbd-kendal.csv").artifact.status == Status.DIAMBIL


def test_paket_bps_hilang_menjadi_kesenjangan(env):
    hasil = env.jalan(paket_bps=env.tmp / "tidak-ada")
    assert tugas(hasil, "paket-bps-kendal").artifact.status == Status.GAGAL
    assert "paket_bps_tidak_ditemukan" in tugas(hasil, "paket-bps-kendal").artifact.detail


def test_paket_dengan_wilayah_lain_ditolak(env):
    manifes = json.loads((env.paket / "manifest.json").read_text(encoding="utf-8"))
    manifes["region_code"] = "3301"
    (env.paket / "manifest.json").write_text(json.dumps(manifes), encoding="utf-8")
    assert tugas(env.jalan(), "paket-bps-kendal").artifact.status == Status.GAGAL


# -- register repo (proyek pelabuhan yang sudah ada) -------------------------------------------------------------


def test_register_pelabuhan_jumlah_proyek_nyata_dilaporkan_apa_adanya(env):
    hasil = env.jalan(tugas_jauh=[])
    audit = tugas(hasil, "port-actuals-audit-2026-12-06.json")
    assert audit.artifact.status == Status.DIAMBIL
    ringkas = ringkas_hasil(hasil)
    assert ringkas["kandidat"]["jumlah_kandidat"] == 1
    assert ringkas["kandidat"]["memenuhi_k18"] == 0 and ringkas["kandidat"]["kekurangan_k18"] == 6
    assert ringkas["kandidat"]["alasan_tidak_memenuhi"] == {
        "data_pra_proyek_tidak_ada": 1, "kegiatan_rutin_bukan_intervensi": 1}
    kandidat = ringkas["kandidat_rinci"][0]
    assert (kandidat["anggaran"], kandidat["realisasi"], kandidat["tahun_harga"], kandidat["fase"]) == (
        "517838000", "481511500", 2023, "operasi")
    assert kandidat["lokasi"] == "Pelabuhan Kendal, Kecamatan Kaliwungu" and kandidat["penyedia"] is None


def test_register_pelabuhan_menolak_pagu_sirup_tanpa_tahun(env):
    audit = tugas(env.jalan(tugas_jauh=[]), "port-actuals-audit-2026-12-06.json")
    assert [r.values["kode"] for r in audit.records if r.kind == "ditolak"] == ["tahun_harga_hilang"]
    assert not [r for r in audit.records if r.kind == "pagu_pengadaan"]
    anggaran = [r.values for r in audit.records if r.kind == "anggaran_program"]
    assert len(anggaran) == 21 and all(v["status_anggaran"] == "anggaran" for v in anggaran)
    assert {v["tahun_harga"] for v in anggaran} == {2018, 2019, 2020, 2021, 2022, 2023}


def test_register_pelabuhan_berstatus_kutipan_belum_terverifikasi(env):
    audit = tugas(env.jalan(tugas_jauh=[]), "port-actuals-audit-2026-12-06.json")
    validate("SourceRecord", audit.source_record)
    assert audit.source_record["evidence_class"] == "draft_quote"
    assert audit.source_record["verification_status"] == "unverified"
    assert "bukan dokumen sumber asli" in audit.source_record["transformation"]


def test_umk_dari_register_nominal_dengan_tahun_berlaku(env):
    umk = [r for r in tugas(env.jalan(tugas_jauh=[]), "port-calibration-v1.json").records if r.kind == "upah_minimum"]
    assert len(umk) == 1
    assert (umk[0].values["nilai"], umk[0].values["tahun_harga"], umk[0].values["dasar_harga"],
            umk[0].values["per"]) == ("3489893", 2027, "berlaku", "bulan")


def test_register_hilang_menjadi_kesenjangan(env, tmp_path):
    klien = HttpClient(env.data, transport=env.site.transport, allowlist_path=env.allowlist)
    kosong = tmp_path / "repo-kosong"
    kosong.mkdir()
    with klien:
        hasil = run_collector(EkonomiCollector(klien, paket_bps=env.paket.parent, akar_repo=kosong, tugas_jauh=[]))
    assert tugas(hasil, "port-actuals-audit-2026-12-06.json").artifact.detail == "register_repo_tidak_terbaca"


# -- manifes yang dikomit --------------------------------------------------------------------------------------------


def test_manifes_dikomit_konsisten_dengan_keadaan_pengambilan_langsung():
    manifes = load_manifest(MANIFES_REPO)
    assert manifes is not None and manifes["format"] == "kendal-sumber-manifest/1" and manifes["kelompok"] == "ekonomi"
    nama = {b["nama"] for b in manifes["berkas"]}
    assert {"dda.pdf", "ikk.pdf", "exp.pdf", "port-actuals-audit-2026-12-06.json",
            "port-calibration-v1.json"} <= nama
    assert len(nama) == len(manifes["berkas"])
    for berkas in manifes["berkas"]:
        validate("SourceRecord", berkas["source_record"])
        assert berkas["source_record"]["license"].startswith("tidak_diketahui")
        assert berkas["atribusi"]["perlakuan_lisensi"] == "referensi_saja"
    assert {g["tugas"] for g in manifes["kesenjangan"]} == {t.filename for t in TUGAS_JAUH}
    assert {g["status"] for g in manifes["kesenjangan"]} == {"kontak_belum_ditetapkan"}
    assert all("belum dijalankan" in g["jenis_data_diminta"] for g in manifes["kesenjangan"])
    assert manifes["kolom_pribadi_dibuang"] == []
