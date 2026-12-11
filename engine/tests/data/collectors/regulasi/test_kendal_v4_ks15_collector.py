import json

import httpx
import pytest

from kendal.contract import validate
from kendal.data.collectors import HttpClient, Status, diff_manifest, load_manifest, run_collector
from kendal.data.collectors.regulasi import (
    PLANNED, PageReadError, RegulasiCollector, RegulasiSource, build_gap_manifest, pages_of, read_pages,
)
from kendal.theory import Mapping, add_proposals, find_statements, load_catalog, propose_rules
from test_kendal_v4_ks15_reg_support import (
    BANNER, SYNTH_PAGES, SYNTHETIC_HOST, make_pdf, write_allowlist,
)

REPO = __import__("pathlib").Path(__file__).resolve().parents[5]


@pytest.fixture(autouse=True)
def no_network(monkeypatch):
    import socket

    def refuse(*args, **kwargs):
        raise AssertionError("tes tidak boleh menyentuh jaringan")

    for name in ("connect", "connect_ex"):
        monkeypatch.setattr(socket.socket, name, refuse)
    monkeypatch.setattr(socket, "create_connection", refuse)
    monkeypatch.setattr(socket, "getaddrinfo", refuse)


class Clock:
    def __init__(self):
        self.t = 1_800_000_000.0

    def now(self):
        return self.t

    def sleep(self, seconds):
        self.t += seconds


def synthetic_source(**over):
    base = dict(source_id="sintetis-dokumen-uji", filename="sintetis-dokumen-uji.pdf",
                url=f"https://{SYNTHETIC_HOST}/uji.pdf", title="Dokumen sintetis uji (bukan regulasi)",
                publisher="Uji", synthetic=True, region_scope="Wilayah Uji", valid_from="2020-01-01",
                requested_data="rekaman sintetis")
    base.update(over)
    return RegulasiSource(**base)


def make_env(tmp_path, body, *, robots="User-agent: *\nAllow: /\n", hosts=(SYNTHETIC_HOST,)):
    clock = Clock()
    seen = []

    def handler(request):
        seen.append(request.url.path)
        if request.url.path == "/robots.txt":
            return httpx.Response(200, text=robots)
        if request.url.path == "/uji.pdf":
            return httpx.Response(200, content=body["pdf"], headers={"content-type": "application/pdf"})
        return httpx.Response(404, text="tidak ada")

    client = HttpClient(tmp_path / "data", transport=httpx.MockTransport(handler), clock=clock.now,
                        sleep=clock.sleep, allowlist_path=write_allowlist(tmp_path / "al.json", hosts))
    return client, seen


def test_plan_satu_tugas_per_sumber_dengan_nama_berkas_unik():
    sources = [synthetic_source(), synthetic_source(source_id="sintetis-dua", filename="sintetis-dua.pdf")]
    tasks = RegulasiCollector(None, sources).plan()
    assert [t.filename for t in tasks] == ["sintetis-dokumen-uji.pdf", "sintetis-dua.pdf"]
    assert all(t.group == "regulasi" and t.license_allows_fetch for t in tasks)
    with pytest.raises(ValueError, match="unik"):
        RegulasiCollector(None, [synthetic_source(), synthetic_source(source_id="lain")])
    with pytest.raises(ValueError, match="unik"):
        RegulasiCollector(None, [synthetic_source(), synthetic_source(filename="lain.pdf")])


def test_rencana_sumber_nyata_filename_unik_dan_url_https():
    assert len({s.filename for s in PLANNED}) == len(PLANNED) == 4
    assert all(s.url.startswith("https://") and not s.synthetic for s in PLANNED)


def test_ambil_rekaman_sintetis_normalisasi_per_halaman_dan_sourcerecord_berlabel(tmp_path):
    client, seen = make_env(tmp_path, {"pdf": make_pdf(SYNTH_PAGES)})
    manifest = tmp_path / "out" / "regulasi.manifest.json"
    result = run_collector(RegulasiCollector(client, [synthetic_source()]), manifest_path=manifest)
    (task,) = result.results
    assert task.artifact.status is Status.DIAMBIL and seen == ["/robots.txt", "/uji.pdf"]
    kinds = [r.kind for r in task.records]
    assert kinds == ["dokumen", "halaman_regulasi", "halaman_regulasi", "halaman_regulasi"]
    assert task.records[0].values["jumlah_halaman"] == 3
    pages = pages_of(task)
    assert [n for n, _ in pages] == [1, 2, 3] and BANNER in pages[1][1] and "paling jauh 7 km" in pages[1][1]
    source = validate("SourceRecord", task.source_record)
    assert (source["evidence_class"], source["verification_status"], source["access"]) == \
        ("synthetic", "synthetic", "synthetic")
    assert len(source["sha256"]) == 64 and task.attribution["tautan"].endswith("/uji.pdf")
    entry = result.manifest["berkas"][0]
    assert entry["jumlah_baris"] == 4 and entry["kelas_bukti"] == "synthetic"


def test_ekstraksi_ujung_ke_ujung_dari_rekaman_sintetis_menjadi_usulan_tapi_ditolak_katalog_nyata(tmp_path):
    client, _ = make_env(tmp_path, {"pdf": make_pdf(SYNTH_PAGES)})
    result = run_collector(RegulasiCollector(client, [synthetic_source()]))
    (task,) = result.results
    statements = find_statements("sintetis-dokumen-uji", pages_of(task))
    assert [(s.page, s.value, s.unit) for s in statements] == [(2, 7, "km"), (3, 2000, "m²")]
    mappings = [Mapping("sd-jarak", "pendidikan", "SD uji", "jarak_maks_uji", "km", "hard", ("sekolah dasar", "permukiman")),
                Mapping("sd-luas", "pendidikan", "SD uji", "luas_min_uji", "m²", "hard", ("sekolah dasar", "lahan"))]
    source_entry = {"source_id": "sintetis-dokumen-uji", "title": task.source_record["title"], "publisher": "Uji",
                    "source_uri": task.source_record["source_uri"], "sha256": task.source_record["sha256"],
                    "page_count": 3, "evidence_class": "synthetic", "accessed_date": task.source_record["accessed_date"]}
    rules, skipped = propose_rules(statements, mappings, region_scope="Wilayah Uji", valid_from="2020-01-01",
                                   sources={"sintetis-dokumen-uji": source_entry})
    assert len(rules) == 2 and skipped == [] and {r["approval"] for r in rules} == {"usulan"}
    catalog = load_catalog()
    with pytest.raises(ValueError, match="sintetis"):
        add_proposals(catalog, source_entry, rules)
    grown = add_proposals(catalog, source_entry, rules, allow_synthetic=True)
    assert len(grown["rules"]) == 2 and catalog["rules"] == []


def test_ulang_tanpa_perubahan_manifes_sama_dan_sumber_berubah_memberi_snapshot_baru(tmp_path):
    body = {"pdf": make_pdf(SYNTH_PAGES)}
    client, _ = make_env(tmp_path, body)
    manifest = tmp_path / "out" / "regulasi.manifest.json"
    first = run_collector(RegulasiCollector(client, [synthetic_source()]), manifest_path=manifest)
    before = manifest.read_bytes()
    second = run_collector(RegulasiCollector(client, [synthetic_source()]), manifest_path=manifest)
    assert second.results[0].artifact.status is Status.TIDAK_BERUBAH
    assert manifest.read_bytes() == before and second.manifest_changed is False
    body["pdf"] = make_pdf(SYNTH_PAGES + [f"{BANNER}. Halaman baru."])
    third = run_collector(RegulasiCollector(client, [synthetic_source()]), manifest_path=manifest)
    assert third.diff.snapshot_baru is True and third.manifest["berkas"][0]["sha256"] != first.manifest["berkas"][0]["sha256"]


def test_robots_melarang_tidak_diunduh_dan_menjadi_kesenjangan(tmp_path):
    client, seen = make_env(tmp_path, {"pdf": make_pdf(SYNTH_PAGES)}, robots="User-agent: *\nDisallow: /\n")
    result = run_collector(RegulasiCollector(client, [synthetic_source()]))
    assert result.results[0].artifact.status is Status.DILARANG_ROBOTS and "/uji.pdf" not in seen
    (gap,) = result.manifest["kesenjangan"]
    assert gap["status"] == "dilarang_robots" and gap["jenis_data_diminta"] == "rekaman sintetis"


def test_domain_di_luar_allowlist_ditolak_tanpa_permintaan(tmp_path):
    client, seen = make_env(tmp_path, {"pdf": make_pdf(SYNTH_PAGES)}, hosts=("lain.example.invalid",))
    result = run_collector(RegulasiCollector(client, [synthetic_source()]))
    assert result.results[0].artifact.status is Status.DOMAIN_TIDAK_DIIZINKAN and seen == []


def test_domain_ditahan_perlu_keputusan_pemilik_tidak_diambil(tmp_path):
    clock = Clock()
    seen = []
    client = HttpClient(tmp_path / "data", clock=clock.now, sleep=clock.sleep,
                        transport=httpx.MockTransport(lambda r: seen.append(r.url.path) or httpx.Response(200)),
                        allowlist_path=write_allowlist(tmp_path / "al.json", mode="perlu_keputusan_pemilik"))
    result = run_collector(RegulasiCollector(client, [synthetic_source()]))
    assert result.results[0].artifact.status is Status.DOMAIN_DITAHAN and seen == []


def test_pengambilan_langsung_ditolak_klien_ks10_tanpa_jaringan_dan_tanpa_kontak(tmp_path):
    al = write_allowlist(tmp_path / "al.json", contact=None, approved_by="pemilik-uji")
    with HttpClient(tmp_path / "data", allowlist_path=al) as client:
        result = run_collector(RegulasiCollector(client, [synthetic_source()]))
    assert result.results[0].artifact.status is Status.KONTAK_BELUM_DITETAPKAN
    assert result.results[0].artifact.path is None
    assert not (tmp_path / "data" / "mentah").exists()


def test_pengambilan_langsung_pada_allowlist_repo_ditolak_untuk_semua_sumber_rencana(tmp_path):
    manifest = tmp_path / "regulasi.manifest.json"
    result = build_gap_manifest(tmp_path / "data", manifest, PLANNED)
    assert {r.artifact.status for r in result.results} == {Status.KONTAK_BELUM_DITETAPKAN}
    assert result.manifest["ringkasan"]["jumlah_berkas"] == 0 and result.manifest["ringkasan"]["jumlah_kesenjangan"] == 4
    assert not (tmp_path / "data" / "mentah").exists()


def test_manifes_dikomit_cocok_dengan_rencana_dan_tidak_memuat_berkas():
    committed = load_manifest(REPO / "contracts" / "kendal" / "sumber" / "regulasi.manifest.json")
    assert committed["kelompok"] == "regulasi" and committed["berkas"] == []
    assert sorted(g["url"] for g in committed["kesenjangan"]) == sorted(s.url for s in PLANNED)
    assert {g["status"] for g in committed["kesenjangan"]} == {"kontak_belum_ditetapkan"}
    assert all(g["jenis_data_diminta"] for g in committed["kesenjangan"])


def test_pembaca_halaman_pdf_teks_dan_kegagalan(tmp_path):
    pdf = tmp_path / "a.pdf"
    pdf.write_bytes(make_pdf(["satu", "", "tiga"]))
    doc = read_pages(pdf)
    assert doc.kind == "pdf" and doc.page_count == 3 and doc.empty_pages == (2,)
    assert [n for n, _ in doc.pages] == [1, 2, 3] and doc.pages[2][1].strip() == "tiga"
    txt = tmp_path / "a.txt"
    txt.write_text("hal satu\fhal dua", encoding="utf-8")
    assert read_pages(txt, "text/plain").pages == ((1, "hal satu"), (2, "hal dua"))
    for name, data, reason in [("rusak.pdf", b"%PDF-1.4\nrusak", "pdf_tidak_terbaca"),
                               ("x.bin", b"\x00\x01\x02", "format_tidak_didukung"),
                               ("l1.txt", b"\xff\xfe\xfa", "teks_bukan_utf8")]:
        path = tmp_path / name
        path.write_bytes(data)
        with pytest.raises(PageReadError, match=reason):
            read_pages(path)


def test_pdf_terenkripsi_tidak_menyamar_sebagai_teks_kosong(tmp_path):
    from pypdf import PdfReader, PdfWriter

    source = tmp_path / "a.pdf"
    source.write_bytes(make_pdf(["satu"]))
    writer = PdfWriter()
    for page in PdfReader(str(source)).pages:
        writer.add_page(page)
    writer.encrypt("rahasia")
    locked = tmp_path / "terkunci.pdf"
    with open(locked, "wb") as handle:
        writer.write(handle)
    with pytest.raises(PageReadError, match="pdf_terenkripsi"):
        read_pages(locked)


def test_kolom_pribadi_pada_rekaman_dibuang_oleh_kerangka(tmp_path):
    client, _ = make_env(tmp_path, {"pdf": make_pdf(SYNTH_PAGES)})
    result = run_collector(RegulasiCollector(client, [synthetic_source()]))
    for record in result.results[0].records:
        assert set(record.values) <= {"source_id", "jenis", "jumlah_halaman", "halaman_tanpa_teks", "halaman", "teks"}
    assert result.results[0].personal_dropped == ()
