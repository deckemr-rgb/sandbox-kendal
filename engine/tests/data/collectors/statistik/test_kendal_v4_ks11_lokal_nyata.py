"""KS-11: kolektor statistik terhadap data lokal yang sudah ada (paket BPS, atlas, kontrak).

Tes ini membaca E:/sandbox-kendal/hasil-bps/kendal/2021-2025 (``SANDBOX_BPS_PACKAGES``) dan
E:/atlas-kendal-runtime (hanya baca) dan GAGAL bila data itu tidak ada (tidak ada skip). Semua tulis
ke ``tmp_path``; pengambilan langsung ke internet ditolak klien (kontak User-Agent dikosongkan di
salinan allowlist uji) dan penjaga jaringan memastikan tidak ada socket yang dibuka.
"""

import json
from pathlib import Path

import pytest

from kendal.data.collectors import Status
from kendal.data.collectors.http import Allowlist, DEFAULT_ALLOWLIST
from kendal.data.collectors.manifest import diff_manifest
from kendal.data.collectors.statistik import Roots
from kendal.data.collectors.statistik.jalankan import jalankan
from kendal_v4_ks11_support import FakeClock, baca_log, files_under, no_network  # noqa: F401

pytestmark = pytest.mark.usefixtures("no_network")

REPO = Path(__file__).resolve().parents[5]
COMMITTED = REPO / "contracts" / "kendal" / "sumber" / "statistik.manifest.json"


@pytest.fixture(scope="module")
def hasil(tmp_path_factory):
    """Satu run penuh terhadap data lokal; gerbang klien: allowlist disetujui tetapi kontak kosong."""
    tmp = tmp_path_factory.mktemp("ks11-nyata")
    document = json.loads(DEFAULT_ALLOWLIST.read_text(encoding="utf-8"))
    document["user_agent"]["contact"] = None
    allow = tmp / "allowlist-uji.json"
    allow.write_text(json.dumps(document), encoding="utf-8")
    clock = FakeClock()
    kwargs = dict(manifest_path=tmp / "statistik.manifest.json", data_dir=tmp / "data", allowlist_path=allow,
                  roots=Roots(), clock=clock.now, sleep=clock.sleep)
    first = jalankan(**kwargs)
    return type("Hasil", (), {"tmp": tmp, "kwargs": kwargs, "first": first, "allow": allow})


def semua(result):
    return [r for task in result.run.results for r in task.records]


def by_kind(result, kind):
    return [r for r in semua(result) if r.kind == kind]


def status(result):
    return {t.task.task_id: t.artifact.status for t in result.run.results}


def test_data_lokal_ada_dan_berkas_lokal_diambil(hasil):
    got = status(hasil.first)
    for key in ("kda2026_pdf", "pdrb_pengeluaran_pdf", "proyeksi_atlas", "indeks_wilayah",
                "batas_big_kecamatan", "batas_big_desa"):
        assert got[key] is Status.DIAMBIL, (key, [t.artifact.detail for t in hasil.first.run.results if t.task.task_id == key])


def test_paket_terpilih_adalah_job_terbesar_yang_lolos_verifikasi(hasil):
    paket = hasil.first.manifest["paket_bps"]
    jobs = [int(p.name) for p in Roots().paket_bps.iterdir() if p.is_dir() and p.name.isdigit()]
    assert int(paket["job"]) == max(jobs) and paket["snapshot_id"].startswith("bps-") and paket["status"] == "parsial"
    assert paket["job_ditolak"] == {}


def test_penduduk_kabupaten_2021_2025_dan_proyeksi_cocok_antar_sumber(hasil):
    penduduk = {r.values["tahun"]: r.values["nilai"] for r in by_kind(hasil.first, "penduduk_kabupaten")}
    assert penduduk == {2021: 1027950, 2022: 1040530, 2023: 1052830, 2024: 1064810, 2025: 1076480}
    proyeksi = {r.values["tahun"]: r for r in by_kind(hasil.first, "proyeksi_penduduk_kabupaten")}
    assert sorted(proyeksi) == list(range(2020, 2036)) and proyeksi[2035].values["nilai"] == 1173250
    assert all(proyeksi[y].values["nilai"] == penduduk[y] and proyeksi[y].values["cocok_dengan_paket_bps"] is True
               for y in penduduk)
    assert proyeksi[2030].values["cocok_dengan_paket_bps"] is None
    laju = {r.values["tahun"]: r.values["nilai"] for r in by_kind(hasil.first, "penduduk_laju_kabupaten")}
    assert laju == {2021: 0.93, 2022: 1.22, 2023: 1.18, 2024: 1.14, 2025: 1.1}


def test_kelompok_umur_47_dari_48_sel_dan_sel_hilang_kosong_dengan_alasan(hasil):
    cells = by_kind(hasil.first, "penduduk_kelompok_umur")
    assert len(cells) == 48 and all(r.values["tahun"] == 2025 for r in cells)
    filled = [r for r in cells if r.values["nilai"] is not None]
    assert len(filled) == 47
    (empty,) = [r for r in cells if r.values["nilai"] is None]
    assert (empty.values["kelompok_umur"], empty.values["jenis_kelamin"]) == ("35-39", "perempuan")
    assert empty.reason_codes == ("diabaikan_oleh_paket_format_ribuan_ambigu",)
    totals = {r.values["kelompok_umur"]: r.values["nilai"] for r in filled if r.values["jenis_kelamin"] == "total"}
    assert len(totals) == 16 and sum(totals.values()) == 1076483 and totals["75+"] == 21646
    by_group = {}
    for r in filled:
        by_group.setdefault(r.values["kelompok_umur"], {})[r.values["jenis_kelamin"]] = r.values["nilai"]
    for group, sex in by_group.items():
        if len(sex) == 3:
            assert sex["laki-laki"] + sex["perempuan"] == sex["total"], group


def test_penduduk_per_kecamatan_2025_cocok_total_sumber_dan_paket(hasil):
    rows = {r.values["nama_kecamatan"]: r for r in by_kind(hasil.first, "penduduk_kecamatan")}
    assert len(rows) == 20
    assert rows["Boja"].values["nilai"] == 89042 and rows["Plantungan"].values["nilai"] == 34419
    assert sum(r.values["nilai"] for r in rows.values()) == 1076483
    assert all(r.reason_codes == () and r.values["wilayah_id"] for r in rows.values()), "satuan jiwa terbukti ke paket"
    assert rows["Kendal"].values["wilayah_id"] == "33.24.15" and rows["Plantungan"].values["wilayah_id"] == "33.24.01"
    assert "kepala tabel menulis ribu" in rows["Boja"].values["catatan_satuan"]


def test_usia_sekolah_per_kecamatan_dan_desa_podes(hasil):
    groups = {}
    for r in by_kind(hasil.first, "penduduk_kelompok_umur_kecamatan"):
        groups[r.values["kelompok_umur"]] = groups.get(r.values["kelompok_umur"], 0) + r.values["nilai"]
    assert groups == {"5-6": 33149, "7-12": 98809, "13-15": 52422}
    desa = by_kind(hasil.first, "desa_kelurahan_per_kecamatan")
    assert len(desa) == 60
    for tahun in (2021, 2024, 2025):
        assert sum(r.values["jumlah"] for r in desa if r.values["tahun"] == tahun) == 286
    coastal_2025 = sum(r.values["tepi_laut"] for r in desa if r.values["tahun"] == 2025)
    assert coastal_2025 == 26 and any(r.values["nol_dari_strip_bps"] for r in desa)


def test_20_kecamatan_dan_286_desa_cocok_dengan_indeks_big_dan_podes_tanpa_selisih(hasil):
    ringkasan = hasil.first.manifest["wilayah"]["ringkasan"]
    assert (ringkasan["kecamatan"], ringkasan["desa_kelurahan"], ringkasan["desa"], ringkasan["kelurahan"]) == (20, 286, 266, 20)
    assert (ringkasan["poligon_big_kecamatan"], ringkasan["poligon_big_desa"]) == (20, 286)
    assert ringkasan["jumlah_selisih"] == 0 and ringkasan["perbandingan_podes"] == "diperiksa"
    assert hasil.first.manifest["wilayah"]["selisih"] == []
    assert all(r.values["status_padanan"] == "cocok" for r in by_kind(hasil.first, "wilayah_desa") + by_kind(hasil.first, "wilayah_kecamatan"))
    assert ringkasan["tidak_diperiksa"], "yang tidak dapat diperiksa tetap dicatat"
    big = by_kind(hasil.first, "batas_big")
    assert sum(1 for r in big if r.values["tingkat"] == "desa" and r.values["jenis"] == "Desa") == 266
    assert sum(1 for r in big if r.values["tingkat"] == "desa" and r.values["jenis"] == "Kelurahan") == 20


def test_pengambilan_langsung_ditolak_klien_dan_tiap_domain_dicatat(hasil):
    got = status(hasil.first)
    http = ("kda2026_halaman", "pdrb_pengeluaran_halaman", "proyeksi_jateng_halaman", "batas_tanahair_beranda",
            "batas_big_beranda", "grid_worldpop_beranda")
    assert all(got[k] is Status.KONTAK_BELUM_DITETAPKAN for k in http)
    assert not any(t.artifact.path for t in hasil.first.run.results if t.task.task_id in http)
    assert not list((hasil.tmp / "data" / "mentah" / "statistik").glob("*/*.html")), "tidak ada berkas hasil internet"
    log = baca_log(hasil.tmp / "data")
    assert {line["hasil"] for line in log} == {"kontak_belum_ditetapkan"} and all(line["status"] is None for line in log)
    langsung = hasil.first.manifest["pengambilan_langsung"]
    assert langsung["dijalankan"] is False and langsung["mode_klien"] == "langsung"
    domains = hasil.first.manifest["status_domain_allowlist"]
    real = Allowlist.load(DEFAULT_ALLOWLIST)
    for host in ("www.bps.go.id", "webapi.bps.go.id", "kendalkab.bps.go.id", "jateng.bps.go.id", "big.go.id",
                 "tanahair.indonesia.go.id", "data.worldpop.org"):
        entry = real.match(host)
        assert domains[host]["mode_allowlist"] == (entry["proposed_mode"] if entry else "tidak_terdaftar"), host
    assert domains["jateng.bps.go.id"]["mode_allowlist"] == "tidak_terdaftar", "domain tidak ada di allowlist draf"
    assert {g["tugas"] for g in hasil.first.manifest["kesenjangan"]} == set(http)
    assert all(g["catatan"] == "pengambilan langsung belum dijalankan" for g in hasil.first.manifest["kesenjangan"])
    tanpa = {t["kunci"]: t for t in hasil.first.manifest["kesenjangan_tanpa_url"]}
    assert set(tanpa) == {"podes_desa_jarak_akses", "sp2020_kecamatan_desa", "webapi_bps_tabel_dinamis",
                          "kda_kecamatan_edisi_lama"}
    assert tanpa["webapi_bps_tabel_dinamis"]["mode_allowlist"] == real.match("webapi.bps.go.id")["proposed_mode"]


def test_cakupan_menyebut_alasan_untuk_setiap_baris_tidak_terisi(hasil):
    rows = hasil.first.manifest["cakupan"]
    for row in rows:
        assert row["status"] in ("terisi", "sebagian", "kosong")
        assert row["alasan_kosong"] if row["status"] != "terisi" else not row["alasan_kosong"], row
        assert 0 <= row["terisi"] <= row["harapan"]
    index = {(r["kelompok_data"], r["tahun"]): r for r in rows}
    assert index[("penduduk_per_kecamatan", "2025")]["status"] == "terisi"
    assert index[("penduduk_per_kecamatan", "2021-2024")]["status"] == "kosong"
    assert index[("kelompok_umur_x_jenis_kelamin", "2025")]["status"] == "sebagian"
    assert index[("kelompok_umur_x_jenis_kelamin", "2025")]["terisi"] == 47
    assert index[("podes_desa_jarak_kemudahan_akses", "2024")]["status"] == "kosong"
    assert index[("grid_penduduk_terbuka_worldpop", "2020")]["alasan_kosong"].startswith("kontak_belum_ditetapkan")
    assert not [r for r in rows if r["kelompok_data"].startswith("podes_desa") and r["status"] != "kosong"]


def test_snapshot_dan_manifes_idempoten_pada_run_ulang(hasil):
    before = (hasil.tmp / "statistik.manifest.json").read_bytes()
    files = files_under(hasil.tmp / "data" / "mentah")
    again = jalankan(**hasil.kwargs)
    got = status(again)
    assert all(got[k] is Status.TIDAK_BERUBAH for k in ("kda2026_pdf", "pdrb_pengeluaran_pdf", "proyeksi_atlas",
                                                         "indeks_wilayah", "batas_big_kecamatan", "batas_big_desa"))
    assert (hasil.tmp / "statistik.manifest.json").read_bytes() == before and not again.manifest_berubah
    assert not again.diff.berbeda and again.snapshot["id"] == hasil.first.snapshot["id"] and not again.snapshot_baru
    assert files_under(hasil.tmp / "data" / "mentah") == files
    assert hasil.first.snapshot["jumlah_rekaman"] == len(semua(hasil.first))


def test_berkas_mentah_lokal_disalin_dengan_hash_sama_dan_tanpa_kolom_pribadi(hasil):
    manifest = hasil.first.manifest
    names = {row["nama"]: row for row in manifest["berkas"]}
    assert set(names) == {"bps-kendal-dalam-angka-2026.pdf", "bps-kendal-pdrb-pengeluaran-2021-2025.pdf",
                          "atlas-penduduk-proyeksi-sp2020.json", "kendal-geography-index.json",
                          "big-batas-kendal-kecamatan.geojson", "big-batas-kendal-desa.geojson"}
    assert manifest["kolom_pribadi_dibuang"] == []
    for row in names.values():
        assert row["url"].startswith("lokal:") and "E:" not in row["url"]
        assert row["source_record"]["sha256"] == row["sha256"] and row["status_verifikasi"] == "unverified"
        assert row["lisensi"].startswith("tidak_diketahui")
    kda = names["bps-kendal-dalam-angka-2026.pdf"]
    assert kda["source_record"]["source_uri"].startswith("https://kendalkab.bps.go.id/id/publication/2026/02/27/")
    assert kda["atribusi"]["penulis"] == "BPS Kabupaten Kendal" and kda["atribusi"]["tautan"]
    assert kda["source_record"]["release_date"] == "2026-02-27"
    assert names["big-batas-kendal-desa.geojson"]["source_record"]["access"] == "restricted"
    for task in hasil.first.run.results:
        if task.artifact.path:
            assert Path(task.artifact.path).is_relative_to(hasil.tmp / "data" / "mentah" / "statistik")


def test_manifes_komit_sinkron_dengan_hasil_run(hasil):
    """contracts/kendal/sumber/statistik.manifest.json = keluaran run ini (tanggal akses diabaikan)."""
    assert COMMITTED.is_file(), "manifes belum dihasilkan: jalankan kendal.data.collectors.statistik.jalankan"
    committed = json.loads(COMMITTED.read_text(encoding="utf-8"))
    diff = diff_manifest(committed, hasil.first.manifest)
    assert not diff.berbeda, diff.ringkas()
    for key in ("status_domain_allowlist", "pengambilan_langsung", "kesenjangan_tanpa_url", "wilayah", "snapshot",
                "cakupan", "paket_bps"):
        assert committed[key] == hasil.first.manifest[key], key
