"""Kerangka kolektor data Sandbox Kendal v2 (KS-10). Lihat docstring tiap modul.

``base`` (antarmuka dan ``run_collector``), ``http`` (klien bersama), ``ratelimit`` (kunci
laju lintas proses), ``manifest`` (manifes deterministik dan diff) dan ``privacy`` (kolom
pribadi).
"""

from .base import (
    Collector, FetchTask, RawArtifact, Record, RunResult, Status, TaskResult,
    build_source_record, resolve_data_dir, run_collector,
)
from .http import Allowlist, HttpClient, USER_AGENT, derive_filename, safe_filename
from .manifest import (
    ManifestDiff, build_manifest, diff_manifest, dump_manifest, load_manifest, write_manifest,
)
from .privacy import (
    PersonalColumnError, assert_no_personal_columns, classify_column, normalize_column,
    personal_columns, strip_personal_columns,
)
from .ratelimit import DomainLimiter, LockTimeout, Permit

__all__ = [
    "Allowlist", "Collector", "DomainLimiter", "FetchTask", "HttpClient", "LockTimeout", "ManifestDiff",
    "Permit", "PersonalColumnError", "RawArtifact", "Record", "RunResult", "Status",
    "TaskResult", "USER_AGENT", "assert_no_personal_columns", "build_manifest",
    "build_source_record", "classify_column", "derive_filename", "diff_manifest",
    "dump_manifest", "load_manifest", "normalize_column", "personal_columns",
    "resolve_data_dir", "run_collector", "safe_filename", "strip_personal_columns",
    "write_manifest",
]
