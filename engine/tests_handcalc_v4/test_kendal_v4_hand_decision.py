"""Tes hitung tangan keputusan: F-SHEET dan F-PRIO. MERAH sampai KS-22/KS-26 selesai."""
import pytest
from kendal import decision, diagnosis
from kendal.contract_v4 import fixture
from v4_handcalc_util import assert_matches

SHEET = fixture("f-sheet")
PRIO = fixture("f-prio")["cases"]


@pytest.mark.parametrize("case", SHEET["cases"], ids=lambda c: f"sheet-{c['case']}")
def test_f_sheet_status_matches_rule_table(case):
    assert_matches(case["expected"], decision.decide_status(case["input"]))


def test_f_sheet_pair_explanation_differs_where_evidence_differs():
    pair = SHEET["pair_explanation"]
    by_name = {c["case"]: c for c in SHEET["cases"]}
    first = decision.decide_status(by_name[pair["from"]]["input"])
    second = decision.decide_status(by_name[pair["to"]]["input"])
    assert first["status"] != second["status"] or first["status_basis"] != second["status_basis"]
    assert pair["expected_status_basis_mentions"] in " ".join(map(str, second["status_basis"]))


@pytest.mark.parametrize("case", PRIO, ids=lambda c: f"prio-{c['case']}")
def test_f_prio_matches_hand_calculation(case):
    assert_matches(case["expected"], diagnosis.prioritize(case["input"]))
