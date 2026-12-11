"""Konflasi duplikat fasilitas (KS-12).

Aturan eksplisit (design.md bagian 4, "Konflasi"): dua objek digabung bila (1) jenis sama (keluarga dan
subjenis hasil klasifikasi), (2) nama ternormalisasi sama dan tidak kosong, dan (3) jarak lingkaran besar
<= ``distance_m``. Jarak maksimum diambil dari ``contracts/kendal/v4/defaults.json``
(``conflation_distance_m``, 150 m, berlabel ``usulan``); nilai yang null berarti ``missing_input`` dan
konflasi berjarak tidak dijalankan (``ValueError``), tidak ada angka karangan.

Normalisasi nama (``normalize_name``): huruf kecil, aksen dilipat, tanda baca menjadi spasi, singkatan
baku Indonesia diperluas lewat tabel ``ABBREVIATIONS`` (mis. ``SDN`` menjadi ``sd negeri``), kata penghubung
kosong tidak dibuang. Dua nama yang sama hanya setelah normalisasi (mis. "SDN 1 Ngabean" dan
"SD Negeri 1 Ngabean") digabung dan perbedaan tulisan mentahnya disimpan sebagai konflik atribut (tidak
ditimpa).

Pengelompokan bersifat tautan tunggal (union-find): rantai objek yang berjarak <= ``distance_m`` antarpasangan
digabung walau ujung-ujungnya lebih jauh. Objek tanpa nama tidak pernah digabung berdasarkan nama. Objek yang
memakai ``building_ref`` sama digabung menjadi SATU aset dengan banyak layanan, bukan dikonflasi (K01).
"""

from collections import defaultdict
from itertools import combinations

from .catalog import fold
from .geo import haversine_m

ABBREVIATIONS = {
    "sdn": "sd negeri", "smpn": "smp negeri", "sman": "sma negeri", "smkn": "smk negeri",
    "mtsn": "mts negeri", "min": "mi negeri", "tkn": "tk negeri", "man": "ma negeri",
    "rsud": "rumah sakit umum daerah", "rsu": "rumah sakit umum", "rs": "rumah sakit",
    "pkm": "puskesmas", "psr": "pasar", "jl": "jalan", "kec": "kecamatan", "kel": "kelurahan",
    "kab": "kabupaten", "dsn": "dusun", "ds": "desa", "tpi": "tempat pelelangan ikan",
}


def normalize_name(name):
    """Nama ternormalisasi untuk pembandingan konflasi (string kosong bila tak ada nama)."""
    tokens = []
    for token in fold(name).split():
        tokens.extend(ABBREVIATIONS.get(token, token).split())
    return " ".join(tokens)


class _Union:
    def __init__(self, n):
        self.parent = list(range(n))

    def find(self, i):
        while self.parent[i] != i:
            self.parent[i] = self.parent[self.parent[i]]
            i = self.parent[i]
        return i

    def union(self, a, b):
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.parent[max(ra, rb)] = min(ra, rb)


def group_items(items, *, distance_m):
    """Kelompokkan ``items`` (daftar objek bermedan ``kind``, ``name``, ``lon``, ``lat``, ``building_ref``).

    ``kind`` adalah pasangan (keluarga, subjenis). Mengembalikan daftar kelompok (daftar indeks terurut) terurut
    menurut indeks terkecil. ``distance_m`` harus angka tidak negatif.
    """
    if distance_m is None:
        raise ValueError("conflation_distance_m berstatus missing_input: konflasi tidak dapat dijalankan")
    if distance_m < 0:
        raise ValueError("distance_m tidak boleh negatif")
    union = _Union(len(items))
    by_building = defaultdict(list)
    for index, item in enumerate(items):
        if item.building_ref:
            by_building[item.building_ref].append(index)
    for indices in by_building.values():
        for other in indices[1:]:
            union.union(indices[0], other)
    names = [normalize_name(item.name) for item in items]
    buckets = defaultdict(list)
    for index, item in enumerate(items):
        if names[index] and item.lon is not None and item.lat is not None:
            buckets[(item.kind, names[index])].append(index)
    for indices in buckets.values():
        for a, b in combinations(indices, 2):
            if union.find(a) == union.find(b):
                continue
            if haversine_m(items[a].lon, items[a].lat, items[b].lon, items[b].lat) <= distance_m:
                union.union(a, b)
    groups = defaultdict(list)
    for index in range(len(items)):
        groups[union.find(index)].append(index)
    return sorted((sorted(g) for g in groups.values()), key=lambda g: g[0])
