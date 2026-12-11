"""Tapak, preferensi tanpa relokasi dan kelayakan hunian (KS-23, K07 K08).

Tanda tangan dibekukan: `prefer(input)` dan `check_housing(input)`. Keduanya murni (tanpa LLM, tanpa
jaringan, tanpa berkas). Metode: docs/methods/kendal-v2-siting.md.
"""
from .housing import CHECKS, check_housing
from .preference import prefer
from .version_diff import diff_versions

__all__ = ["CHECKS", "check_housing", "diff_versions", "prefer"]
