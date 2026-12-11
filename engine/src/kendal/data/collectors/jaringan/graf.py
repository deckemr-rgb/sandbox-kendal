"""Graf jalan Kendal yang dapat dimuat dan dibaca ``scipy.sparse.csgraph`` (KS-13).

Catatan desain (format)
-----------------------
``RoadNetwork`` menyimpan graf sebagai larik numpy (tanpa pickle):

* simpul: ``node_lon``, ``node_lat``, ``node_ref`` (ref REV-C, id simpul OSM untuk penyangga,
  0 untuk simpul fixture), ``node_source`` (0 REV-C, 1 Overpass, 2 fixture), ``node_label``
  (label teks, kosong bila tidak ada);
* ruas jalan (way): ``way_ids``, ``way_class`` (kelas jalan OSM), ``way_dir`` (0 dua arah, 1 searah
  menurut urutan titik, 2 searah kebalikan urutan), ``way_maxspeed`` (km/jam dari tag, NaN bila tidak
  ada) dan ``way_source``;
* segmen (dua titik berurutan pada way): ``seg_a``, ``seg_b``, ``seg_way``, ``seg_len_m`` (haversine
  R=6371008,8 m, sama dengan ``metres`` di router REV-C) dan ``seg_minutes_override`` (menit tetap,
  NaN bila waktu dihitung dari kecepatan; dipakai fixture dan penutupan ruas).

``csr(profil)`` membangun matriks sparse terarah berbobot menit: ruas dua arah menjadi dua busur,
ruas searah satu busur, busur sejajar (simpul sama) diambil yang terkecil (``csr_matrix`` akan
MENJUMLAHKAN duplikat bila tidak dipangkas). Hasilnya dapat langsung diberikan ke
``scipy.sparse.csgraph.dijkstra``. Bobot nol tidak dipakai: segmen dengan menit <= 0 diberi
``MENIT_MINIMUM`` supaya tetap menjadi busur nyata, bukan sel kosong.

Kecepatan per kelas jalan (``ProfilKecepatan``) adalah ASUMSI berlabel ``usulan``, bukan fakta
terukur; tabel awalnya disalin dari router REV-C (``web/app/wilayah-data/map-revc-routing.ts``).
Tidak ada data hambatan (jembatan, arungan, pembatas, penutupan musiman) di graf REV-C; hambatan
yang tersedia hanyalah arah (searah) dan penutupan ruas yang diberikan pemanggil (``blocked_ways``).
"""

from dataclasses import dataclass, field
import json
import math
from pathlib import Path
import re

import numpy as np
from scipy import sparse
from scipy.sparse import csgraph

EARTH_RADIUS_M = 6371008.8
MENIT_MINIMUM = 1e-9
SRC_REVC, SRC_OVERPASS, SRC_FIXTURE = 0, 1, 2
DIR_BOTH, DIR_FORWARD, DIR_REVERSE = 0, 1, 2
_DIR_CODE = {"both": DIR_BOTH, "forward": DIR_FORWARD, "reverse": DIR_REVERSE}
_DIR_NAME = {value: key for key, value in _DIR_CODE.items()}
FORMAT = "kendal-jaringan-graf/1"

# Tabel awal disalin dari ``speeds`` di web/app/wilayah-data/map-revc-routing.ts (km/jam).
KECEPATAN_USULAN = {"motorway": 70, "trunk": 50, "primary": 40, "secondary": 35, "tertiary": 30,
                    "residential": 20, "service": 15}
KECEPATAN_BAWAAN_USULAN = 20


def metres(lon1, lat1, lon2, lat2):
    """Jarak haversine meter (identik dengan ``metres`` di map-revc-contract.ts)."""
    rad = math.pi / 180
    h = (math.sin((lat2 - lat1) * rad / 2) ** 2
         + math.cos(lat1 * rad) * math.cos(lat2 * rad) * math.sin((lon2 - lon1) * rad / 2) ** 2)
    return EARTH_RADIUS_M * 2 * math.asin(math.sqrt(min(1.0, h)))


@dataclass(frozen=True)
class ProfilKecepatan:
    """Kecepatan per kelas jalan. ``status`` selalu ``usulan``: asumsi, bukan fakta."""

    profil_id: str = "kecepatan-kelas-jalan-usulan-v0"
    moda: str = "kendaraan_bermotor"
    kecepatan: dict = field(default_factory=lambda: dict(KECEPATAN_USULAN))
    bawaan: float = KECEPATAN_BAWAAN_USULAN
    status: str = "usulan"
    sumber: str = ("web/app/wilayah-data/map-revc-routing.ts (tabel speeds router REV-C; bawaan 20 "
                   "km/jam untuk kelas tak terdaftar)")
    agreed_by: str | None = None
    kalibrasi: str = "belum_dikalibrasi_terhadap_podes"

    def speed(self, kelas, maxspeed=None):
        """(km/jam, dasar). Tag ``maxspeed`` yang sah didahulukan, seperti router REV-C."""
        if maxspeed is not None and not (isinstance(maxspeed, float) and math.isnan(maxspeed)):
            return float(maxspeed), "tag_maxspeed"
        base = re.sub(r"_link$", "", kelas)
        if base in self.kecepatan:
            return float(self.kecepatan[base]), "tabel_kelas"
        return float(self.bawaan), "bawaan_kelas_tak_terdaftar"

    def describe(self):
        return {"profil_id": self.profil_id, "moda": self.moda, "status": self.status,
                "satuan": "km/jam", "kecepatan": dict(self.kecepatan), "bawaan": self.bawaan,
                "sumber": self.sumber, "agreed_by": self.agreed_by, "kalibrasi": self.kalibrasi,
                "catatan": "Asumsi berlabel, bukan fakta terukur; tidak ada faktor jam atau kemacetan."}


@dataclass(frozen=True)
class WaySpec:
    """Satu ruas jalan masukan: ``points`` = [(ref, lon, lat), ...] dalam urutan geometri."""

    way_id: str
    kelas: str
    arah: str
    maxspeed: float | None
    points: tuple
    sumber: str = "revc"


class NetworkBuilder:
    """Menyusun ``RoadNetwork`` dari ``WaySpec``. Simpul REV-C dikenali dari ref; simpul penyangga
    dicocokkan ke simpul yang sudah ada lewat koordinat 7 desimal (satu kerangka koordinat dengan REV-C)."""

    def __init__(self):
        self._by_key, self._by_coord = {}, {}
        self.lon, self.lat, self.ref, self.source = [], [], [], []
        self.way_ids, self.way_class, self.way_dir, self.way_maxspeed, self.way_source = [], [], [], [], []
        self._way_seen = set()
        self.seg_a, self.seg_b, self.seg_way, self.seg_len = [], [], [], []
        self.duplicate_ways = 0

    def _node(self, ref, x, y, sumber):
        coord = (round(x, 7), round(y, 7))
        if sumber == "revc":
            key = ("r", ref)
        else:
            if coord in self._by_coord:
                return self._by_coord[coord]
            key = ("o", ref)
        index = self._by_key.get(key)
        if index is None:
            index = len(self.lon)
            self._by_key[key] = index
            self.lon.append(x), self.lat.append(y), self.ref.append(int(ref))
            self.source.append(SRC_REVC if sumber == "revc" else SRC_OVERPASS)
        self._by_coord.setdefault(coord, index)
        return index

    def add_way(self, spec):
        if spec.way_id in self._way_seen:
            self.duplicate_ways += 1
            return False
        self._way_seen.add(spec.way_id)
        way = len(self.way_ids)
        self.way_ids.append(spec.way_id), self.way_class.append(spec.kelas)
        self.way_dir.append(_DIR_CODE[spec.arah])
        self.way_maxspeed.append(float("nan") if spec.maxspeed is None else float(spec.maxspeed))
        self.way_source.append(SRC_REVC if spec.sumber == "revc" else SRC_OVERPASS)
        previous = None
        for ref, x, y in spec.points:
            index = self._node(ref, x, y, spec.sumber)
            if previous is not None and previous[0] != index:
                self.seg_a.append(previous[0]), self.seg_b.append(index), self.seg_way.append(way)
                self.seg_len.append(metres(previous[1], previous[2], x, y))
            previous = (index, x, y)
        return True

    def build(self):
        n_seg = len(self.seg_a)
        return RoadNetwork(
            node_lon=np.array(self.lon, dtype=np.float64), node_lat=np.array(self.lat, dtype=np.float64),
            node_ref=np.array(self.ref, dtype=np.int64), node_source=np.array(self.source, dtype=np.int8),
            node_label=np.array([""] * len(self.lon), dtype="<U1"),
            way_ids=np.array(self.way_ids, dtype=str), way_class=np.array(self.way_class, dtype=str),
            way_dir=np.array(self.way_dir, dtype=np.int8),
            way_maxspeed=np.array(self.way_maxspeed, dtype=np.float64),
            way_source=np.array(self.way_source, dtype=np.int8),
            seg_a=np.array(self.seg_a, dtype=np.int32), seg_b=np.array(self.seg_b, dtype=np.int32),
            seg_way=np.array(self.seg_way, dtype=np.int32), seg_len_m=np.array(self.seg_len, dtype=np.float64),
            seg_minutes_override=np.full(n_seg, np.nan),
        )


_ARRAYS = ("node_lon", "node_lat", "node_ref", "node_source", "node_label", "way_ids", "way_class",
           "way_dir", "way_maxspeed", "way_source", "seg_a", "seg_b", "seg_way", "seg_len_m",
           "seg_minutes_override")


@dataclass
class RoadNetwork:
    node_lon: np.ndarray
    node_lat: np.ndarray
    node_ref: np.ndarray
    node_source: np.ndarray
    node_label: np.ndarray
    way_ids: np.ndarray
    way_class: np.ndarray
    way_dir: np.ndarray
    way_maxspeed: np.ndarray
    way_source: np.ndarray
    seg_a: np.ndarray
    seg_b: np.ndarray
    seg_way: np.ndarray
    seg_len_m: np.ndarray
    seg_minutes_override: np.ndarray

    # -- ukuran -----------------------------------------------------------------------------

    @property
    def n_nodes(self):
        return int(self.node_lon.size)

    @property
    def n_segments(self):
        return int(self.seg_a.size)

    @property
    def n_ways(self):
        return int(self.way_ids.size)

    # -- fixture ------------------------------------------------------------------------------

    @classmethod
    def from_edge_list(cls, nodes, edges):
        """Graf dari bentuk fixture F-ACC-2: ``nodes`` label, ``edges`` = [{a, b, minutes}] tak berarah."""
        index = {label: i for i, label in enumerate(nodes)}
        for edge in edges:
            if edge["a"] not in index or edge["b"] not in index:
                raise ValueError(f"Ruas merujuk simpul tak dikenal: {edge['a']}-{edge['b']}")
            if not edge["minutes"] > 0:
                raise ValueError("Menit ruas harus positif")
        n_edge = len(edges)
        return cls(
            node_lon=np.zeros(len(nodes)), node_lat=np.zeros(len(nodes)),
            node_ref=np.zeros(len(nodes), dtype=np.int64),
            node_source=np.full(len(nodes), SRC_FIXTURE, dtype=np.int8),
            node_label=np.array(list(nodes), dtype=str),
            way_ids=np.array([f"fixture:{i}" for i in range(n_edge)], dtype=str),
            way_class=np.array(["fixture"] * n_edge, dtype=str),
            way_dir=np.zeros(n_edge, dtype=np.int8), way_maxspeed=np.full(n_edge, np.nan),
            way_source=np.full(n_edge, SRC_FIXTURE, dtype=np.int8),
            seg_a=np.array([index[e["a"]] for e in edges], dtype=np.int32),
            seg_b=np.array([index[e["b"]] for e in edges], dtype=np.int32),
            seg_way=np.arange(n_edge, dtype=np.int32), seg_len_m=np.zeros(n_edge),
            seg_minutes_override=np.array([float(e["minutes"]) for e in edges]),
        )

    def label_index(self, labels):
        lookup = {str(label): i for i, label in enumerate(self.node_label) if label}
        return [lookup[label] for label in labels]

    # -- waktu --------------------------------------------------------------------------------

    def segment_minutes(self, profil=None):
        """Menit per segmen: override bila ada, selain itu panjang / kecepatan kelas (asumsi)."""
        profil = profil or ProfilKecepatan()
        way_speed = np.empty(self.n_ways)
        for i in range(self.n_ways):
            way_speed[i] = profil.speed(str(self.way_class[i]), self.way_maxspeed[i])[0]
        speed_ms = way_speed[self.seg_way] * 1000.0 / 60.0  # meter per menit
        minutes = self.seg_len_m / speed_ms
        minutes = np.where(np.isnan(self.seg_minutes_override), minutes, self.seg_minutes_override)
        return np.maximum(minutes, MENIT_MINIMUM)

    def csr(self, profil=None, *, blocked_ways=()):
        """Matriks sparse terarah (menit) untuk ``csgraph.dijkstra``. ``blocked_ways`` = id way yang ditutup."""
        minutes = self.segment_minutes(profil)
        keep = np.ones(self.n_segments, dtype=bool)
        if blocked_ways:
            names = {str(way) for way in blocked_ways}
            blocked = [i for i, way in enumerate(self.way_ids) if str(way) in names]
            keep = ~np.isin(self.seg_way, blocked)
        a, b, way, w = self.seg_a[keep], self.seg_b[keep], self.seg_way[keep], minutes[keep]
        direction = self.way_dir[way]
        fwd, rev = direction != DIR_REVERSE, direction != DIR_FORWARD
        rows = np.concatenate([a[fwd], b[rev]]).astype(np.int64)
        cols = np.concatenate([b[fwd], a[rev]]).astype(np.int64)
        vals = np.concatenate([w[fwd], w[rev]])
        n = self.n_nodes
        if rows.size == 0:
            return sparse.csr_matrix((n, n))
        key = rows * n + cols
        order = np.argsort(key, kind="stable")
        key, vals = key[order], vals[order]
        starts = np.flatnonzero(np.concatenate([[True], key[1:] != key[:-1]]))
        vals = np.minimum.reduceat(vals, starts)
        key = key[starts]
        return sparse.csr_matrix((vals, (key // n, key % n)), shape=(n, n))

    def shortest_times(self, sources, profil=None, *, blocked_ways=()):
        """Baris per sumber (indeks simpul): menit terpendek ke semua simpul, ``inf`` bila tak terjangkau."""
        graph = self.csr(profil, blocked_ways=blocked_ways)
        return csgraph.dijkstra(graph, directed=True, indices=list(sources))

    # -- keterhubungan ------------------------------------------------------------------------

    def components(self, profil=None):
        """(label komponen lemah, label komponen kuat) per simpul."""
        graph = self.csr(profil)
        weak = csgraph.connected_components(graph, directed=False)[1]
        strong = csgraph.connected_components(graph, directed=True, connection="strong")[1]
        return weak, strong

    def extent(self):
        return (float(self.node_lon.min()), float(self.node_lat.min()),
                float(self.node_lon.max()), float(self.node_lat.max()))

    # -- simpan dan muat -------------------------------------------------------------------------

    def save(self, directory, *, meta=None):
        directory = Path(directory)
        directory.mkdir(parents=True, exist_ok=True)
        np.savez_compressed(directory / "graf.npz", **{name: getattr(self, name) for name in _ARRAYS})
        document = {"format": FORMAT, "n_nodes": self.n_nodes, "n_segments": self.n_segments,
                    "n_ways": self.n_ways, "arah": _DIR_NAME, "meta": meta or {}}
        (directory / "graf.meta.json").write_text(
            json.dumps(document, sort_keys=True, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
        return directory / "graf.npz"

    @classmethod
    def load(cls, directory):
        directory = Path(directory)
        meta = json.loads((directory / "graf.meta.json").read_text(encoding="utf-8"))
        if meta.get("format") != FORMAT:
            raise ValueError(f"Format graf tidak dikenal: {meta.get('format')}")
        with np.load(directory / "graf.npz", allow_pickle=False) as data:
            return cls(**{name: data[name] for name in _ARRAYS})
