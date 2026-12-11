"""Katalog teori dan aturan berversi (KS-15, K03).

Antarmuka publik: ``load_catalog``, ``rules_for_mode``, ``conflict_report``,
``resolve_indicator``, ``value_or_raise``, ``held_indicators``, ``detect_conflicts``,
``validate_rule``, ``find_statements``, ``propose_rules``, ``approve_rule``.
Metode: ``docs/methods/kendal-v2-theory.md``.
"""
from kendal.contract_v4 import not_implemented  # noqa: F401  (dipertahankan dari stub KS-00)

from .catalog import (
    CATALOG_PATH, add_proposals, approve_rule, catalog_problems, conflict_report, dump_catalog,
    empty_catalog, family_summary, load_catalog, render_markdown, rules_for_mode, validate_catalog,
    withdraw_rule, write_catalog,
)
from .conflicts import (
    REASON_CONFLICT, REASON_NO_APPROVED, REASON_NO_RULE, RuleConflictError, detect_conflicts,
    held_indicators, resolve_indicator, value_or_raise,
)
from .extraction import Mapping, Statement, find_statements, propose_rules
from .rules import FAMILIES, indicator_id, rule_problems, validate_rule

__all__ = [
    "CATALOG_PATH", "FAMILIES", "Mapping", "REASON_CONFLICT", "REASON_NO_APPROVED", "REASON_NO_RULE",
    "RuleConflictError", "Statement", "add_proposals", "approve_rule", "catalog_problems",
    "conflict_report", "detect_conflicts", "dump_catalog", "empty_catalog", "family_summary",
    "find_statements", "held_indicators", "indicator_id", "load_catalog", "propose_rules",
    "render_markdown", "resolve_indicator", "rule_problems", "rules_for_mode", "run",
    "validate_catalog", "validate_rule", "value_or_raise", "withdraw_rule", "write_catalog",
]


def run(context=None):
    """Ringkasan katalog sebagai hasil modul. Tidak ada angka: tanpa aturan disetujui hasilnya ``missing_input``."""
    from kendal.contract import module_result

    catalog = load_catalog()
    approved = rules_for_mode(catalog, "keputusan")
    status = "missing_input" if not approved["rules"] else "computed"
    diagnostics = {"status": status, "rule_version": catalog["version"],
                   "jumlah_aturan": len(catalog["rules"]), "jumlah_disetujui": len(approved["rules"]),
                   "reason_codes": approved["reason_codes"]}
    return module_result((), diagnostics, ())
