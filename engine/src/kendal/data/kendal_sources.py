"""Reviewed local sources and inventory for the first Kendal as-of snapshot."""

from dataclasses import replace
from hashlib import file_digest, sha256
import json
from pathlib import Path

from kendal.contract import ROOT, canonical_hash

from .baseline import BASELINE_CUTOFF, LayerMetadata, SourceRecord, build_baseline
from .coverage import audit_feature_coverage, normalize_quantity

_ACCESS_DATE = "2026-12-04"
_KENDAL = "Kabupaten Kendal"
_ATLAS_SCOPE = "Kendal dan konteks sekitar paket Atlas"
_ATLAS = "Atlas Kendal"
_GEOFABRIK_URI = "https://download.geofabrik.de/asia/indonesia/java/java-261129.osm.pbf"
_WORLD_COVER_URI = (
    "https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/"
    "ESA_WorldCover_10m_2021_v200_S09E108_Map.tif"
)
_ARCHIVE = "arsip-bab-kelayakan-2026-12-03/public/financial-feasibility"
_OSM = "osm-java-2026-11-29"
_WORLD_COVER = "esa-worldcover-2021-v200-kendal"
_BIG = "big-kendal-admin"
_DISTRICTS = "atlas-big-kendal-districts"
_VILLAGES = "atlas-big-kendal-villages"
_BASE = "atlas-dunia-kabupaten"
_COMBINED = "atlas-dunia-kabupaten-gabungan"
_VEGETATION = "atlas-dunia-kabupaten-vegetasi"
_ROADS = "atlas-odbl-road-export"
_BUILDINGS = "atlas-odbl-building-export"
_OVERTURE = "overture-buildings-2026-11-18.0"
_PLACES = "overture-places-2026-11-18.0"
_SEGMENTS = "overture-transportation-2026-11-18.0"
_MAP_AUDIT = "atlas-peta2d-catalog-audit"


def _read_approved(root, relative):
    path = (root / relative).resolve()
    if not path.is_relative_to(root):
        raise ValueError("Approved artifact path escapes its input root")
    return path if path.is_file() else None


def _artifact(root, relative, digest, *, document=False):
    path = _read_approved(root, relative)
    if path is None:
        return {"artifact_missing": True}, None, None
    if document:
        content = path.read_bytes()
        if sha256(content).hexdigest() != digest:
            raise ValueError("Source artifact sha256 does not match")
        return {"sha256": digest, "locator": relative}, content, json.loads(content)
    if digest is None:
        with path.open("rb") as stream:
            digest = file_digest(stream, "sha256").hexdigest()
    return {"sha256": digest, "locator": relative}, path, None


def _local_source(source_id, title, *, parent_source_ids=(), source_version="local-audit-2026-12-04", **fields):
    return SourceRecord(
        source_id=source_id, publisher=_ATLAS, title=title,
        source_version=source_version, accessed_at=_ACCESS_DATE,
        spatial_scope=_ATLAS_SCOPE, rights="local_only",
        evidence_class="derived" if parent_source_ids else "reference",
        parent_source_ids=parent_source_ids, **fields,
    )


def _candidate(source_id, publisher, title, uri, scope, *, version="unverified", released=None,
               observed_from=None, observed_to=None, note):
    return SourceRecord(
        source_id=source_id, publisher=publisher, title=title, uri=uri, spatial_scope=scope,
        rights="reference_only", source_version=version, released_at=released,
        accessed_at=_ACCESS_DATE if released else None,
        observed_from=observed_from, observed_to=observed_to,
        evidence_class="reference", reconciliation_notes=note,
    )


def _candidate_sources():
    return (
        _candidate("bps-kendal-dalam-angka-2026", "BPS Kabupaten Kendal", "Kabupaten Kendal Dalam Angka 2026",
                   "https://kendalkab.bps.go.id/id/publication/2026/02/27/61419e6430e382c6572419d2/"
                   "kabupaten-kendal-dalam-angka-2026.html", _KENDAL, version="33240.26002",
                   released="2026-02-27", note="Periode dan tingkat publikasi mengikuti tabel. Data tabel dan izin perlu diperiksa."),
        _candidate("bps-podes-2024", "BPS", "Statistik Potensi Desa Indonesia 2024",
                   "https://www.bps.go.id/id/publication/2024/12/10/2f5217e2d6a695a0830290a7/statistik-",
                   "Indonesia", version="2024", released="2024-12-10",
                   note="Publikasi nasional. Perlu tabel tingkat Kendal atau desa dan izin pemrosesan."),
        _candidate("bps-irio-2016", "BPS", "Tabel Interregional Input-Output Indonesia Tahun 2016",
                   "https://www.bps.go.id/id/publication/2021/12/29/3ea49c0d856eceaba836792d/"
                   "tabelinterregional-input-output-indonesia-tahun-2016-tahun-anggaran-2021.html",
                   "Indonesia, antarprovinsi", version="2016/TA 2021", released="2021-12-29",
                   observed_from="2016-01-01", observed_to="2016-12-31",
                   note="Perlu matriks, basis harga, padanan sektor dan parameter regionalisasi Kendal."),
        _candidate("kendal-satu-data", "Pemerintah Kabupaten Kendal", "Satu Data Kendal",
                   "https://data.kendalkab.go.id/", _KENDAL,
                   note="Pin edisi, tingkat publikasi, cakupan waktu dan izin per seri."),
        _candidate("bappenas-sepakat", "Kementerian PPN/Bappenas", "SEPAKAT",
                   "https://sepakat-demo.bappenas.go.id/", "Indonesia",
                   note="Konteks kebijakan. Perlu seri Kendal, periode, versi dan hak akses."),
        _candidate("bappenas-rpjmn-2025-2029", "Kementerian PPN/Bappenas", "RPJMN 2025–2029",
                   "https://jdih.bappenas.go.id/peraturan/peraturanpresiden", "Indonesia",
                   version="Perpres 12/2025", note="Rujukan kebijakan nasional. Pin naskah dan lampiran resmi terkait."),
        _candidate("kendal-rdtr-2025", "Pemerintah Kabupaten Kendal", "Pengumuman Perbup RDTR Kabupaten Kendal",
                   "https://kendalkab.go.id/pengumuman/id/20250904001/"
                   "peraturan_bupati_rencana_detail_tata_ruang_rdtr_kabupaten_kendal",
                   "Brangsong, Kaliwungu, Boja, Patebon", version="Pengumuman 20250904001",
                   released="2025-09-04", note="Periksa edisi lampiran resmi, geometri, hak dan cakupan zona."),
        _candidate("bnpb-inarisk", "BNPB", "InaRISK",
                   "https://inarisk.bnpb.go.id/portal/Unduh", "Indonesia",
                   note="Perlu versi, datum, resolusi dan izin layer yang sesuai, termasuk banjir dan bahaya pesisir."),
        _candidate("bmkg-data-online", "BMKG", "Data Online BMKG", "https://dataonline.bmkg.go.id/", "Indonesia",
                   note="Perlu stasiun, periode, cakupan, resolusi dan hak penggunaan."),
    )


def _geography_audits(boundaries, geography):
    districts = [row["id"] for row in geography["kecamatan"]]
    villages = [row["id"] for row in geography["desa"]]
    if len(districts) != len(set(districts)) or len(villages) != len(set(villages)):
        raise ValueError("Duplicate ID in the supplied geography index")
    for row in geography["desa"]:
        if row["districtId"] not in districts or row["id"].rsplit(".", 1)[0] != row["districtId"]:
            raise ValueError("Invalid village parent in the supplied geography index")
    results = {}
    for key, (expected, attrs) in {
        _DISTRICTS: (districts, ("nama",)),
        _VILLAGES: (villages, ("nama", "tipadm")),
    }.items():
        document = boundaries.get(key)
        if document is not None:
            if document.get("type") != "FeatureCollection":
                raise ValueError("Boundary audit requires a GeoJSON FeatureCollection")
            results[key] = audit_feature_coverage((
                {"id": f.get("id"), "attributes": f.get("properties") or {}, "geometry": f.get("geometry")}
                for f in document["features"]
            ), expected_ids=expected, required_attributes=attrs)
    return results


def _catalog_audit(doc, prefix):
    if doc is None:
        return None
    if doc.get("skema") != 1:
        raise ValueError("Unknown Atlas manifest schema")
    return audit_feature_coverage(
        {"id": row["jalur"], "attributes": {"sha256": row["sha256"], "bytes": row["ukuran"]}}
        for row in doc["aset"] if row["jalur"].startswith(prefix + "/")
    )


def _layers(documents, geography):
    audit = _geography_audits(documents, geography)

    def audited(layer_id, source_id, theme, result, unit, why):
        return LayerMetadata(
            layer_id=layer_id, source_ids=(source_id,), thematic_group=theme, geography_scope=_KENDAL,
            coverage_count=result["coverage_count"] if result else None,
            coverage_denominator=result["coverage_denominator"] if result else None,
            coverage_unit=unit, audit=result, missing_reason=why,
            service_health="metadata_checked" if result else "not_checked",
        )

    def gap(layer_id, theme, why, ids=(), max_m=None):
        return LayerMetadata(
            layer_id=layer_id, thematic_group=theme, geography_scope=_KENDAL,
            source_ids=ids, max_resolution_m=max_m, missing_reason=why, data_ready=False,
        )

    terrain = _catalog_audit(documents.get(_BASE), "medan")
    buildings = _catalog_audit(documents.get(_BASE), "bangunan")
    vegetation = _catalog_audit(documents.get(_COMBINED), "vegetasi")
    encoded = documents.get(_MAP_AUDIT)
    return [
        LayerMetadata(
            layer_id="land-cover", source_ids=(_WORLD_COVER,), thematic_group="land_cover",
            geography_scope="Ubin S09E108 mencakup Kendal",
            resolution_m=normalize_quantity("1000", "cm", "m"),
            attribution="ESA WorldCover project 2021, v200 © ESA; CC BY 4.0",
            missing_reason="Tutupan 2021. Cakupan piksel valid di batas Kendal belum dihitung.",
            stale_after="2025-12-31",
        ),
        LayerMetadata(
            layer_id="osm-inventory", source_ids=(_OSM,), thematic_group="vector_inventory",
            geography_scope="Ekstrak Jawa mencakup Kendal",
            attribution="© OpenStreetMap contributors · Geofabrik · ODbL 1.0",
            missing_reason="Artefak PBF sumber. Jumlah fitur unik Kendal per kategori belum diaudit.",
        ),
        audited("admin-districts", _DISTRICTS, "administrative", audit.get(_DISTRICTS), "kecamatan",
                "Edisi publikasi BIG dan izin distribusi belum dibuktikan."),
        audited("admin-villages", _VILLAGES, "administrative", audit.get(_VILLAGES), "desa/kelurahan",
                "Edisi publikasi BIG dan izin distribusi belum dibuktikan."),
        audited("atlas-terrain", _BASE, "terrain", terrain, "entri katalog",
                "Satu entri PMTiles. Datum WGS84 elipsoid; konversi LWS dan ketersediaan paket belum terbukti."),
        audited("atlas-buildings", _BASE, "buildings", buildings, "entri katalog",
                "Entri ubin termasuk lintas LOD. Jumlah bangunan unik dan tinggi bersumber belum diaudit."),
        audited("atlas-vegetation", _COMBINED, "vegetation", vegetation, "entri katalog",
                "Entri aset gabungan. Spesies dan ketinggian tidak mewakili survei vegetasi lengkap."),
        LayerMetadata(
            layer_id="roads", source_ids=(_ROADS, _MAP_AUDIT), thematic_group="roads",
            geography_scope=_ATLAS_SCOPE, coverage_count=encoded["fitur_terkode"]["jalan"] if encoded else None,
            coverage_unit="fitur terenkode per ubin",
            missing_reason="Fitur terenkode dapat berulang lintas ubin. ID unik dan cakupan jalan belum diperiksa.",
        ),
        gap("building-footprints", "buildings", "Cek duplikasi, sumber tinggi, dan persyaratan per rekaman.", (_BUILDINGS,)),
        gap("imagery", "imagery", "Periode citra Juli 2024–Agustus 2025. Rilis artefak dan hak mosaik belum terbukti.", (_BASE,)),
        gap("poi-retail", "poi", "Validasi klasifikasi, duplikasi lintas sumber dan status usaha.", (_OSM, _PLACES)),
        gap("schools", "education", "Cocokkan objek dengan daftar sekolah bertanggal dan berizin.", (_OSM,)),
        gap("health-facilities", "health", "Cocokkan ID resmi fasilitas, lokasi dan cakupan layanan.", (_OSM,)),
        gap("markets", "poi", "Cocokkan pasar dengan inventaris Pemkab Kendal yang bertanggal.", (_OSM,)),
        gap("drainage", "water", "Perlu jaringan, atribut penampang dan cakupan terdokumentasi."),
        gap("water-network", "water", "Perlu jaringan berizin dengan tanggal, kapasitas, dan wilayah layanan."),
        gap("zoning", "zoning", "Perlu lampiran vektor RDTR dan edisi resmi untuk tiap tapak.", ("kendal-rdtr-2025",)),
        gap("flood-coastal-hazards", "hazards", "Perlu simpan versi peta, datum dan kesesuaian tapak.",
            ("bnpb-inarisk", "bmkg-data-online")),
        gap("local-statistics", "social", "Perlu tabel sosial dengan definisi, cakupan dan izin pakai.",
            ("bps-kendal-dalam-angka-2026", "bps-podes-2024", "kendal-satu-data")),
        gap("regional-io", "economy", "Perlu matriks resmi dan regionalisasi Kendal.", ("bps-irio-2016",)),
    ]


def load_baseline(atlas_root, *, fs_root=None, geography_index=None, cutoff_at=BASELINE_CUTOFF,
                  expected_manifest_hash=None):
    """Build the reviewed catalog from explicit, read-only Atlas/FS roots."""
    atlas = Path(atlas_root).resolve()
    fs = Path(fs_root).resolve() if fs_root is not None else None
    if geography_index is None:
        index = ROOT / "contracts" / "county" / "geography-index.json"
        geography_index = json.loads(index.read_text(encoding="utf-8"))
    sources, artifacts, documents = [], {}, {}

    def bind(source, relative, digest=None, *, document=False, root=atlas):
        metadata, content, parsed = _artifact(root, relative, digest, document=document)
        sources.append(replace(source, **metadata))
        if content is not None:
            artifacts[source.source_id] = content
        if document and parsed is not None:
            documents[source.source_id] = parsed

    bind(SourceRecord(
        source_id=_OSM, publisher="OpenStreetMap contributors / Geofabrik", title="Ekstrak OpenStreetMap Jawa",
        spatial_scope="Jawa", source_version="2026-11-29", uri=_GEOFABRIK_URI,
        rights="open", license="ODbL-1.0", evidence_class="primary", accessed_at=_ACCESS_DATE,
        observed_to="2026-11-29T21:21:19+00:00", released_at="2026-11-29T23:56:54+00:00",
        availability_evidence=_GEOFABRIK_URI + ".md5",
        resolution_or_scale="Vektor dengan ketelitian bervariasi",
        reconciliation_notes="Rilis dari Last-Modified penerbit. MD5 cocok dengan checksum penerbit; batas observasi dari header replikasi PBF."
    ), "dunia-mentah-kabupaten/osm/java-261129.osm.pbf",
         "aedfe5723792b5a831fd961b79168b74d0c05f9bfdb45c8f069e3532fb880ae5")
    bind(SourceRecord(
        source_id=_WORLD_COVER, publisher="ESA WorldCover project", title="ESA WorldCover 2021 v200 S09E108",
        spatial_scope="Ubin S09E108", source_version="2021 v200", uri=_WORLD_COVER_URI,
        rights="open", license="CC-BY-4.0", evidence_class="primary", accessed_at=_ACCESS_DATE,
        observed_from="2021-01-01", observed_to="2021-12-31", released_at="2022-10-28",
        availability_evidence="https://doi.org/10.5281/zenodo.7254221",
        resolution_or_scale="10 m",
        reconciliation_notes="Versi 2021 v200. Ukuran dan ETag multipart cocok dengan metadata objek penerbit."
    ), "dunia-mentah-kabupaten/worldcover/ESA_WorldCover_10m_2021_v200_S09E108_Map.tif",
         "bf4f882126af54bcfa8a85ba632f585fd80e9b1ab8994d5332442af592f58763")
    bind(SourceRecord(
        source_id=_BIG, publisher="Badan Informasi Geospasial (BIG) / Atlas Kendal",
        title="Batas administrasi Kabupaten Kendal", source_version="arsip lokal BIG/Atlas",
        accessed_at=_ACCESS_DATE, spatial_scope=_KENDAL, evidence_class="primary",
        rights="local_only", license="Izin publikasi BIG belum terverifikasi",
        reconciliation_notes="Tanggal publikasi resmi dan skala sumber belum terbukti."
    ), "public/data/kendal-kabupaten.geojson",
         "882de1b135107e1e5f68c0e2aec2de368bdda6be7ea0b1372fe0efcd992ea92a")
    for key, area, digest in (
        (_DISTRICTS, "kecamatan", "6491e5ff14f7a1505410c9c245fbca39494a6945a17a4b5e749fb6ad44b53715"),
        (_VILLAGES, "desa", "6dedcba800811d45f8b5707f4faa1a668c45ce34e16a3c7b0539528699043081"),
    ):
        bind(_local_source(key, f"Batas {area} Kendal", parent_source_ids=(_BIG,)),
             f"public/data/kendal-{area}.geojson", digest, document=True)
    for key, variant, digest in (
        (_BASE, "dunia-kabupaten", "b30cecb60bea0f08237e23ad653c3fcc55ed90bc52ff81f2072b514adcd31061"),
        (_COMBINED, "dunia-kabupaten-gabungan", "13f0664d6115df4e115478ccacd2b6e4a91772ea582f8dc6388d613bc9cb96c3"),
        (_VEGETATION, "dunia-kabupaten-vegetasi", "0ecbfc885a4497e45fa61d4998c09f1dcc0e358571a14e9ab63794a25c53d53a"),
    ):
        bind(_local_source(
            key, f"Manifest Atlas {variant}", parent_source_ids=(_BIG, _OSM, _WORLD_COVER),
            source_version=f"manifest-skema-1/{variant}",
            reconciliation_notes="Varian paket dan tingkat detail berbeda; pertahankan versi dan audit per paket.",
        ), f"public/{variant}/manifest.json", digest, document=True)
    for key, theme, filename, digest, license_scope in (
        (_OVERTURE, "buildings", "bangunan", "c56f4b0c1efc20f4538a8d996e998902a88abf80c99f2b67ed98a7a811cb6545",
         "ODbL-1.0, CC-BY-4.0 dan CDLA-Permissive-2.0 menurut asal rekaman"),
        (_PLACES, "places", "places", "e8b05fce97cb7103a7f166a23dc50903e174eebce9cf0c07412685c8c5da4420",
         "CDLA-Permissive-2.0, Apache-2.0 dan CC0-1.0 menurut asal rekaman"),
        (_SEGMENTS, "transportation", "segmen", "207fb5e3f7891c5d01878c95fbf7009067ebd6a14aecb6838f200c9c690eb444",
         "ODbL-1.0 dengan atribusi menurut asal rekaman"),
    ):
        bind(SourceRecord(
            source_id=key, publisher="Overture Maps Foundation / Atlas Kendal",
            title=f"Overture {theme} | fragmen Atlas", source_version="2026-11-18.0",
            spatial_scope=_ATLAS_SCOPE, evidence_class="reference", rights="local_only",
            license=license_scope, accessed_at=_ACCESS_DATE,
            uri="https://stac.overturemaps.org/2026-11-18.0/",
            reconciliation_notes="Edisi upstream ditemukan. Rentang observasi rekaman dan waktu pembuatan fragmen belum terbukti."
        ), f"dunia-mentah-kabupaten/overture/overture-{filename}.parquet", digest)
    for key, filename, digest, parents in (
        (_ROADS, "jalan", "c3fd4c49580c7382b30c95988eb60750daadaad977ae32085eca7b3d53fe9a1d", (_OSM, _SEGMENTS)),
        (_BUILDINGS, "bangunan", "0b69daa0385b20ebf5bbf885586d73fb1936dbda18bebe996353e7ccfbceb9fd", (_OSM, _OVERTURE)),
    ):
        bind(_local_source(
            key, f"GeoParquet {filename} Atlas", parent_source_ids=parents,
            license="ODbL-1.0; syarat dan atribusi per rekaman mengikuti LISENSI-DATA.md Atlas",
        ), f"public/data/unduh/kendal-{filename}-odbl.parquet", digest)
    bind(_local_source(
        _MAP_AUDIT, "Audit fitur terenkode peta Atlas", parent_source_ids=(_BASE,),
    ), "data/turunan/dunia/bukti-peta2d.json",
         "224f16cebbc18846fcaa32c27dd8af77e0f092577e092f50b0565e8195e761dc", document=True)
    for key, name in (
        ("workbook", "Model-Finansial-Program-Pelabuhan-Kendal-Tahap1-3.xlsx"),
        ("assumptions", "Buku-Asumsi.xlsx"), ("technical-market", "teknis-pasar.json"),
        ("regional-institutions", "ekonomi-kelembagaan.json"), ("sensitivity", "sensitivitas.json"),
    ):
        bind(_local_source(
            f"atlas-fs-{key}", "Arsip model proyek Pelabuhan Kendal", purpose="context",
            source_version="arsip 2026-12-03", license="Konteks model proyek, lokal",
            reconciliation_notes="Tanggal dasar model FS 2026-12-01. Arsip konteks, di luar kondisi wilayah historis.",
        ), f"{_ARCHIVE}/{name}")
    if fs is not None:
        for key, relative in (
            ("fs-f1-model-context", "laporan-tahap/F1-usulan-keputusan.md"),
            ("fs-owner-plan-context", "PLAN.md"),
            ("fs-f1-catalog-context", "data/MANIFEST-MASTER.csv"),
        ):
            bind(SourceRecord(
                source_id=key, publisher="Kajian FS Pelabuhan Kendal", title="Register konteks kajian proyek",
                source_version="checkpoint lokal 2026-12-04", accessed_at=_ACCESS_DATE, spatial_scope=_KENDAL,
                purpose="context", rights="local_only", evidence_class="reference", license="Pemakaian lokal",
            ), relative, root=fs)
    sources.extend(_candidate_sources())
    return build_baseline(
        sources, _layers(documents, geography_index),
        geography_version=geography_index["source"]["version"], geography_hash=canonical_hash(geography_index),
        artifacts=artifacts,
        cutoff_at=cutoff_at, expected_manifest_hash=expected_manifest_hash,
    )
