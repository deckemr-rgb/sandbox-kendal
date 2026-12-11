"""Akses dua langkah dan alokasi warga unik (KS-21). Stub KS-00: diganti pemilik task.

Antarmuka dibekukan oleh fixture F-ACC dan F-ALLOC di contracts/fixtures/kendal-v4/.
"""
from kendal.contract_v4 import not_implemented


def two_step(input):
    """R_j dan A_i (design.md bagian 5 langkah 3). Masukan/keluaran: lihat contracts/fixtures/kendal-v4/f-acc.json."""
    return not_implemented("kendal.access.two_step")


def allocate(input):
    """Alokasi dua tahap HiGHS (design.md bagian 5 langkah 4). Lihat f-alloc.json."""
    return not_implemented("kendal.access.allocate")


def shortest_times(input):
    """Waktu tempuh terpendek Dijkstra pada graf sparse (design.md bagian 5 langkah 2). Lihat f-acc-2.json bagian network."""
    return not_implemented("kendal.access.shortest_times")
