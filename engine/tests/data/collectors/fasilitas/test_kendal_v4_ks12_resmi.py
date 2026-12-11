"""Tes kolektor daftar resmi dan OSM (KS-12) terhadap rekaman sintetis berlabel, tanpa jaringan."""
import json
from types import SimpleNamespace

import pytest

from kendal.contract import validate
from kendal.data.collectors import HttpClient, Status, run_collector
from kendal.data.collectors.fasilitas import (
    BpjsCollector, FasilitasCollector, KemdikbudCollector, KemenagCollector, KemenkesCollector, OverpassCollector,
    PasarCollector, parse_opening_hours,
)
from kendal_v4_ks12_collector_support import (
    HOSTS, REKAMAN_FILES, URLS, FakeClock, Site, no_network, rekaman, serve_all, write_allowlist,  # noqa: F401
)

pytestmark = pytest.mark.usefixtures("no_network")

BBOX = (-7.10, 110.00, -7.00, 110.20)


@pytest.fixture
def env(tmp_path):
    clock = FakeClock()
    site = serve_all(Site(clock))
    data = tmp_path / "data"
    # pii_gate=False: fixture berisi data pribadi untuk menguji lapis kedua (normalize); gerbang klien diuji di test_kendal_v4_ks10_rev_privasi.py
    client = HttpClient(data, transport=site.transport, clock=clock.now, sleep=clock.sleep,
                        allowlist_path=write_allowlist(tmp_path / "allowlist.json"), pii_gate=False)
    return SimpleNamespace(clock=clock, site=site, data=data, client=client, tmp=tmp_path,
                           manifest=tmp_path / "out" / "fasilitas.manifest.json")


def collector(env, cls, **kw):
    kw.setdefault("synthetic", True)
    if cls is OverpassCollector:
        return cls(env.client, base_url=URLS[cls.key], **kw)
    return cls(env.client, url=URLS[cls.key], **kw)


def run(env, cls, **kw):
    result = run_collector(collector(env, cls, **kw), manifest_path=env.manifest, clock=env.clock.now)
    (item,) = result.results
    assert item.artifact.status == Status.DIAMBIL, item.artifact.detail
    return result, item


def by_ref(item):
    return {r.values["object_ref"]: r.values for r in item.records}


# -- Kemdikbud ---------------------------------------------------------------------------------

def test_kemdikbud_kolom_pribadi_dibuang_dan_baris_nilai_pribadi_dilewati(env):
    result, item = run(env, KemdikbudCollector)
    rows = by_ref(item)
    assert set(rows) == {f"kemdikbud:2030000{i}" for i in (1, 2, 3, 4, 6, 7)}  # baris 5 memuat nomor telepon
    stats = item.attribution["catatan_normalisasi"]
    assert stats["baris_dibaca"] == 7 and stats["baris_dilewati_nilai_pribadi"] == {"telepon": 1}
    assert {"nik_kepala_sekolah", "no_hp", "nama_siswa"} <= set(stats["kolom_sumber_dibuang"])
    text = json.dumps(result.manifest, ensure_ascii=False) + json.dumps([r.values for r in item.records])
    for secret in ("3324000000000001", "081200000001", "081234567890", "Siswa Uji"):
        assert secret not in text
    for values in rows.values():
        assert not {"nik_kepala_sekolah", "no_hp", "nama_siswa"} & set(values)


def test_kemdikbud_kategori_koordinat_kode_desa_dan_kapasitas_eksplisit(env):
    _, item = run(env, KemdikbudCollector)
    rows = by_ref(item)
    first = rows["kemdikbud:20300001"]
    assert (first["name"], first["category"], first["lon"], first["lat"]) == ("SDN 1 Ngabean", "elementary_school", 110.05, -7.05)
    assert first["admin_codes"] == ["33.24.01.2001"] and first["source_rank"] == 0
    assert first["capacity"] == {"kind": "ruang_kelas", "value": "6", "unit": "ruang", "period": "stok",
                                 "effective_from": "2026-07-01", "effective_to": None}
    assert first["functions"] == [["kebencanaan", "tempat_evakuasi"]]
    assert rows["kemdikbud:20300002"]["admin_codes"] == ["33.24.01.2001"]  # 3324012001 -> kode bertitik
    assert rows["kemdikbud:20300002"]["capacity"] is None
    assert rows["kemdikbud:20300003"]["capacity"]["effective_from"] is None  # jumlah ada, tanggal rujukan tidak
    no_coords = rows["kemdikbud:20300004"]
    assert no_coords["lon"] is None and no_coords["lat"] is None
    assert rows["kemdikbud:20300007"]["category"] == "specialty_school"
    assert item.attribution["catatan_normalisasi"]["baris_tanpa_koordinat"] == 1


def test_kemdikbud_tanggal_rujukan_pemanggil_melengkapi_kapasitas_yang_tak_bertanggal(env):
    _, item = run(env, KemdikbudCollector, data_date="2026-07-15")
    assert by_ref(item)["kemdikbud:20300003"]["capacity"]["effective_from"] == "2026-07-15"
    assert by_ref(item)["kemdikbud:20300001"]["capacity"]["effective_from"] == "2026-07-01"  # kolom sumber menang


def test_provenance_sintetis_berlabel_dan_non_sintetis_referensi_saja(env):
    _, item = run(env, KemdikbudCollector)
    record = item.source_record
    validate("SourceRecord", record)
    assert (record["evidence_class"], record["verification_status"], record["access"]) == ("synthetic", "synthetic", "synthetic")
    assert record["license"].startswith("sintetis") and record["sha256"] == item.artifact.sha256
    real = run_collector(collector(env, KemdikbudCollector, synthetic=False), clock=env.clock.now).results[0]
    assert real.source_record["license"] == "tidak_diketahui; diperlakukan referensi_saja"
    assert (real.source_record["evidence_class"], real.source_record["verification_status"]) == ("observation", "unverified")
    assert real.source_record["observed_period"] == "tidak_diketahui"


# -- Kemenag, Kemenkes, BPJS, pasar -------------------------------------------------------------

def test_kemenag_jenjang_madrasah_dipetakan(env):
    _, item = run(env, KemenagCollector)
    rows = by_ref(item)
    assert {k.split(":")[1][-2:]: v["category"] for k, v in rows.items()} == {
        "01": "elementary_school", "02": "middle_school", "03": "high_school", "04": "school"}
    assert rows["kemenag:111233240002"]["capacity"]["value"] == "12"
    assert rows["kemenag:111233240003"]["capacity"] is None


def test_kemenkes_baris_perorangan_dilewati_dan_status_operasi_dari_kolom_eksplisit(env):
    _, item = run(env, KemenkesCollector)
    rows = by_ref(item)
    assert set(rows) == {"kemenkes:P3324010001", "kemenkes:P3324010002", "kemenkes:R3324010001", "kemenkes:A3324010001"}
    assert item.attribution["catatan_normalisasi"]["baris_dilewati_perorangan"] == 1
    assert "Contoh Perorangan" not in json.dumps([r.values for r in item.records])
    assert [rows[f"kemenkes:{k}"]["category"] for k in ("P3324010001", "P3324010002", "R3324010001", "A3324010001")] == [
        "puskesmas", "pustu", "hospital", "pharmacy"]
    assert rows["kemenkes:P3324010001"]["status"] == "aktif" and rows["kemenkes:A3324010001"]["status"] == "tidak_beroperasi"
    assert rows["kemenkes:P3324010002"]["status"] == "tidak_diketahui"
    assert rows["kemenkes:P3324010001"]["capacity"] == {
        "kind": "tempat_tidur", "value": "10", "unit": "tempat_tidur", "period": "stok",
        "effective_from": "2026-06-30", "effective_to": None}
    assert "no_telepon" not in rows["kemenkes:P3324010001"]


def test_bpjs_dokter_perorangan_dilewati_alamat_rumah_dibuang_peringkat_di_bawah_kemenkes(env):
    _, item = run(env, BpjsCollector)
    assert [r.values["name"] for r in item.records] == ["Puskesmas Uji Utara", "Klinik Pratama Uji Sehat"]
    assert all(r.values["source_rank"] == 1 for r in item.records)
    assert item.attribution["catatan_normalisasi"]["baris_dilewati_perorangan"] == 1
    assert "alamat_rumah" in item.attribution["catatan_normalisasi"]["kolom_sumber_dibuang"]
    assert all(r.values["object_ref"].startswith("bpjs:h-") for r in item.records)  # tanpa ID sumber: hash isi baris


def test_pasar_kapasitas_lapak_didahulukan_dan_tpi_tanpa_kapasitas(env):
    _, item = run(env, PasarCollector)
    rows = {v["name"]: v for v in by_ref(item).values()}
    assert rows["Pasar Uji Baru"]["category"] == "marketplace"
    assert rows["Pasar Uji Baru"]["capacity"]["kind"] == "lapak" and rows["Pasar Uji Baru"]["capacity"]["value"] == "120"
    assert rows["TPI Uji Pantai"]["category"] == "tpi" and rows["TPI Uji Pantai"]["capacity"] is None
    assert rows["Pasar Uji Lama"]["capacity"]["kind"] == "kios" and rows["Pasar Uji Lama"]["capacity"]["value"] == "35"


# -- OSM / Overpass -----------------------------------------------------------------------------

def test_overpass_klasifikasi_tag_whitelist_dan_tanpa_tag_kontak(env):
    result, item = run(env, OverpassCollector, bbox=BBOX)
    rows = by_ref(item)
    assert {k: v["category"] for k, v in rows.items()} == {
        "osm:node/9001": "townhall", "osm:way/9002": "muslim_place_of_worship", "osm:node/9003": "christian_place_of_worship",
        "osm:node/9004": "park", "osm:node/9005": "assembly_point", "osm:relation/9007": "fire_station",
        "osm:node/9009": "shelter"}
    assert rows["osm:way/9002"]["lon"] == 110.052  # pusat way
    assert rows["osm:relation/9007"]["lon"] is None  # tanpa pusat: tidak digeokode
    text = json.dumps([r.values for r in item.records]) + json.dumps(result.manifest, ensure_ascii=False)
    for secret in ("081200000002", "Pemerintah Desa", "081200000009"):
        assert secret not in text
    stats = item.attribution["catatan_normalisasi"]
    assert stats["baris_kategori_tidak_dikenal"] == 1 and stats["baris_dilewati_nilai_pribadi"] == {"telepon": 1}
    assert stats["baris_tanpa_koordinat"] == 1
    assert "ODbL" in item.source_record["license"] or item.source_record["license"].startswith("sintetis")
    assert "OpenStreetMap contributors" in item.attribution["atribusi"]


def test_overpass_jam_buka_hanya_bila_terurai_dan_kapasitas_tidak_dibaca(env):
    _, item = run(env, OverpassCollector, bbox=BBOX)
    rows = by_ref(item)
    assert [d["day"] for d in rows["osm:node/9001"]["schedule"]] == ["sen", "sel", "rab", "kam", "jum"]
    assert rows["osm:node/9001"]["schedule"][0] == {"day": "sen", "open": "08:00", "close": "15:00"}
    assert len(rows["osm:way/9002"]["schedule"]) == 7
    assert rows["osm:node/9004"]["schedule"] is None  # "PH off" tidak diurai: tidak ditebak
    assert rows["osm:node/9003"]["schedule"] is None
    assert all(v["capacity"] is None for v in rows.values())


def test_overpass_url_memuat_kotak_dan_non_sintetis_berlisensi_odbl(env):
    task = OverpassCollector(env.client, bbox=BBOX).plan()[0]
    assert task.url.startswith("https://overpass-api.de/api/interpreter?data=")
    assert "out%20center%20tags" in task.url and "-7.10000%2C110.00000%2C-7.00000%2C110.20000" in task.url
    assert "ODbL" in OverpassCollector(env.client, bbox=BBOX).license_text


@pytest.mark.parametrize("text,expected", [
    ("Mo-Fr 07:00-14:00", ["sen", "sel", "rab", "kam", "jum"]),
    ("Mo,We,Fr 09:00-10:00", ["sen", "rab", "jum"]),
    ("Mo-Fr 07:00-14:00; Sa 07:00-12:00", ["sen", "sel", "rab", "kam", "jum", "sab"]),
    ("24/7", ["sen", "sel", "rab", "kam", "jum", "sab", "min"]),
    ("Sa-Su 08:00-17:00", ["sab", "min"]),
])
def test_parse_opening_hours_subset_yang_dikenal(text, expected):
    rows = parse_opening_hours(text)
    assert [r["day"] for r in rows] == expected
    assert all(set(r) == {"day", "open", "close"} for r in rows)


@pytest.mark.parametrize("text", [
    None, "", "sunrise-sunset", "Mo-Fr 07:00-12:00,13:00-16:00", "Mo-Fr 07:00-14:00; PH off", "Mo-Fr 14:00-07:00",
    "Fr-Mo 07:00-14:00", "Mo 07:00-12:00; Mo 13:00-16:00", "Jan-Mar Mo 07:00-12:00", "Mo-Fr 7-14"])
def test_parse_opening_hours_tidak_menebak_format_lain(text):
    assert parse_opening_hours(text) is None


# -- siklus kolektor: idempotensi, perubahan sumber, robots, allowlist --------------------------

def test_ulang_tanpa_perubahan_manifes_sama_dan_sumber_berubah_memberi_snapshot_baru(env):
    def go():
        return run_collector(collector(env, KemdikbudCollector), manifest_path=env.manifest, clock=env.clock.now)

    first = go()
    saved = env.manifest.read_bytes()
    second = go()
    assert second.results[0].artifact.status == Status.TIDAK_BERUBAH
    assert env.manifest.read_bytes() == saved and not second.diff.berbeda
    env.site.body(HOSTS["kemdikbud"], "/uji/" + REKAMAN_FILES["kemdikbud"],
                  rekaman("kemdikbud") + b"20300008,SD Baru,SD,Negeri,-7.0310,110.0310,33.24.01.2001,2,2026-07-01,,,,\n")
    third = go()
    assert third.results[0].artifact.status == Status.DIAMBIL and third.diff.snapshot_baru
    assert third.manifest["berkas"][0]["sha256"] != first.manifest["berkas"][0]["sha256"]
    assert third.manifest["berkas"][0]["jumlah_baris"] == first.manifest["berkas"][0]["jumlah_baris"] + 1


def test_sumber_yang_melarang_pengambilan_otomatis_tidak_diunduh_dan_menjadi_kesenjangan(env):
    env.site.robots(HOSTS["kemenkes"], "User-agent: *\nDisallow: /")
    result = run_collector(collector(env, KemenkesCollector), manifest_path=env.manifest, clock=env.clock.now)
    (item,) = result.results
    assert item.artifact.status == Status.DILARANG_ROBOTS and item.records == ()
    assert not [r for r in env.site.data_requests() if r[0] == HOSTS["kemenkes"]]
    (gap,) = result.manifest["kesenjangan"]
    assert gap["status"] == "dilarang_robots" and "fasyankes" in gap["jenis_data_diminta"]
    assert result.manifest["berkas"] == []


def test_host_di_luar_allowlist_atau_ditahan_ditolak_tanpa_permintaan(tmp_path):
    clock, site = FakeClock(), serve_all(Site(FakeClock()))
    allow = write_allowlist(tmp_path / "a.json", hosts=(HOSTS["kemdikbud"], HOSTS["kemenkes"]),
                            modes={HOSTS["kemenkes"]: "ditahan_tos_belum_dibaca"})
    client = HttpClient(tmp_path / "data", transport=site.transport, clock=clock.now, sleep=clock.sleep, allowlist_path=allow,
                        pii_gate=False)  # fixture Kemdikbud memuat PII (uji lapis kedua)
    tasks = FasilitasCollector([KemdikbudCollector(client, url=URLS["kemdikbud"]), KemenkesCollector(client, url=URLS["kemenkes"]),
                                BpjsCollector(client, url=URLS["bpjs"])])
    result = run_collector(tasks, clock=clock.now)
    statuses = {r.task.task_id: r.artifact.status for r in result.results}
    assert statuses == {"kemdikbud": Status.DIAMBIL, "kemenkes": Status.DOMAIN_DITAHAN, "bpjs": Status.DOMAIN_TIDAK_DIIZINKAN}
    assert {r[0] for r in site.data_requests()} == {HOSTS["kemdikbud"]}
    assert {g["tugas"]: g["status"] for g in result.manifest["kesenjangan"]} == {
        "kemenkes": "domain_ditahan", "bpjs": "domain_tidak_diizinkan"}


@pytest.mark.parametrize("approved,contact,status", [
    ("pemilik", None, Status.KONTAK_BELUM_DITETAPKAN), (None, "uji@example.invalid", Status.ALLOWLIST_BELUM_DISETUJUI)])
def test_pengambilan_langsung_ditolak_klien_dan_dicatat_belum_dijalankan(tmp_path, approved, contact, status):
    allow = write_allowlist(tmp_path / "a.json", approved_by=approved, contact=contact)
    client = HttpClient(tmp_path / "data", allowlist_path=allow)  # tanpa transport: pengambilan langsung
    members = [cls(client, url=None) for cls in (KemdikbudCollector, KemenagCollector, KemenkesCollector, BpjsCollector, PasarCollector)]
    members.append(OverpassCollector(client, bbox=BBOX))
    result = run_collector(FasilitasCollector(members), manifest_path=tmp_path / "m.json")
    assert {r.artifact.status for r in result.results} == {status}
    assert all(r.records == () for r in result.results) and result.manifest["berkas"] == []
    assert len(result.manifest["kesenjangan"]) == 6
    for gap in result.manifest["kesenjangan"]:
        assert "pengambilan langsung belum dijalankan" in gap["jenis_data_diminta"]
        assert gap["tindakan_pemilik"]
    notes = {g["tugas"]: g["jenis_data_diminta"] for g in result.manifest["kesenjangan"]}
    assert "alamat berkas belum terverifikasi" in notes["kemdikbud"] and "alamat berkas belum terverifikasi" not in notes["osm-overpass"]
    assert "allowlist: boleh_ambil_setelah_persetujuan" in notes["kemdikbud"]
    assert not (tmp_path / "data" / "mentah").exists()  # tidak ada unduhan


def test_host_tak_terdaftar_dicatat_di_keterangan_tugas(tmp_path):
    allow = write_allowlist(tmp_path / "a.json", hosts=(HOSTS["kemdikbud"],))
    client = HttpClient(tmp_path / "data", allowlist_path=allow)
    (task,) = BpjsCollector(client).plan()
    assert "allowlist: host www.bpjs-kesehatan.go.id tidak terdaftar" in task.requested_data
    assert task.filename == "bpjs-faskes-kendal.csv" and task.task_id == "bpjs"


def test_filename_dan_task_id_unik_per_kelompok(env):
    members = [cls(env.client) for cls in (KemdikbudCollector, KemenagCollector, KemenkesCollector, BpjsCollector, PasarCollector)]
    members.append(OverpassCollector(env.client, bbox=BBOX))
    tasks = FasilitasCollector(members).plan()
    assert len({t.filename for t in tasks}) == len({t.task_id for t in tasks}) == 6
    assert {t.group for t in tasks} == {"fasilitas"}
    clone = FasilitasCollector([KemdikbudCollector(env.client), KemdikbudCollector(env.client)])
    with pytest.raises(ValueError, match="task_id ganda"):
        clone.plan()
