"""Sebaran penduduk per desa (KS-16): estimasi berlabel, bukan data resmi.

Penduduk kecamatan 2025 (snapshot statistik KS-11) dialokasikan ke desa/kelurahan secara proporsional terhadap proksi
jumlah bangunan OSM per desa dari indeks REV-C lokal. Setiap angka berlabel ``diestimasi`` dan ``illustrative``.
"""

from .adaptor import zones_demand_dari_penduduk
from .alokasi import METHOD, QUALITY, STATUS, alokasikan
from .bangunan import hitung_bangunan_per_desa
from .snapshot import bangun_dan_tulis, bangun_dokumen, load_desa_population

__all__ = ["METHOD", "QUALITY", "STATUS", "alokasikan", "bangun_dan_tulis", "bangun_dokumen",
           "hitung_bangunan_per_desa", "load_desa_population", "zones_demand_dari_penduduk"]
