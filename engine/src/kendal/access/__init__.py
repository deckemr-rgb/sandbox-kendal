"""Akses dua langkah dan alokasi warga unik (KS-21).

Antarmuka dibekukan oleh fixture F-ACC, F-ACC-2 dan F-ALLOC di contracts/fixtures/kendal-v4/.
Tanda tangan ``two_step``, ``allocate`` dan ``shortest_times`` tidak berubah; isinya di ``core``.
Adaptor data nyata (permintaan desa, simpul terdekat, AccessMatrix) ada di ``adapter``.
"""
from .core import allocate, kernel_weight, shortest_times, two_step  # noqa: F401
