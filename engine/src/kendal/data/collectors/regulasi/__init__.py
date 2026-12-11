"""Kolektor regulasi (KS-15). Lihat ``collector``, ``pages`` dan ``sumber``."""
from .collector import GROUP, MANIFEST_NAME, RegulasiCollector, build_gap_manifest, pages_of
from .pages import DocumentPages, PageReadError, read_pages
from .sumber import PLANNED, RegulasiSource

__all__ = ["DocumentPages", "GROUP", "MANIFEST_NAME", "PLANNED", "PageReadError", "RegulasiCollector",
           "RegulasiSource", "build_gap_manifest", "pages_of", "read_pages"]
