"""Tes hitung tangan aliran dampak: F-FLOW dan F-PORT. MERAH sampai KS-25 selesai.

Konvensi masukan yang dibekukan KS-00: `run_flows({"channel": "procurement", **input})` untuk jalur pengadaan dan
`run_flows({"channel": "user_saving", **input})` untuk jalur penggunaan layanan. Hasil memuat `values` dan `flows`
(daftar FlowLedger). ID aliran tidak dibandingkan; rantai induk dan base_value anak = nilai induk diperiksa.
"""
from decimal import Decimal

import pytest
from kendal.contract_v4 import fixture, schema_errors
from kendal.regional import chain, combinations
from v4_handcalc_util import assert_matches

FLOW = fixture("f-flow")
PORT = fixture("f-port")["cases"]
PROCUREMENT = sorted(FLOW["procurement_cases"])


@pytest.mark.parametrize("name", PROCUREMENT)
def test_procurement_values_match_hand_calculation(name):
    case = FLOW["procurement_cases"][name]
    result = chain.run_flows({"channel": "procurement", **case["input"]})
    assert_matches(case["expected"]["values"], result["values"])


@pytest.mark.parametrize("name", PROCUREMENT)
def test_procurement_flows_are_a_valid_chain(name):
    case = FLOW["procurement_cases"][name]
    flows = chain.run_flows({"channel": "procurement", **case["input"]})["flows"]
    expected = case["expected"]["flows"]
    assert len(flows) == len(expected)
    by_id = {flow["flow_id"]: flow for flow in flows}
    for flow, wanted in zip(flows, expected):
        assert schema_errors("FlowLedger", flow) == {}
        for key in ("channel", "base_value", "ratio", "value", "payer", "payee"):
            assert_matches({key: wanted[key]}, flow)
        parent = flow.get("parent_flow_id")
        if parent:
            assert Decimal(flow["base_value"]) == Decimal(by_id[parent]["value"])
        assert Decimal(flow["value"]) == Decimal(flow["base_value"]) * Decimal(flow["ratio"])


def test_zero_supplier_share_gives_zero_downstream():
    case = FLOW["procurement_cases"]["A60_porsi_pemasok_0"]
    result = chain.run_flows({"channel": "procurement", **case["input"]})
    assert_matches(case["expected"]["values"], result["values"])


def test_service_use_path_is_independent_of_procurement():
    case = FLOW["service_use_path"]
    result = chain.run_flows({"channel": "user_saving", **case["input"]})
    assert_matches(case["expected"], result["values"])


@pytest.mark.parametrize("case", PORT, ids=lambda c: f"port-{c['case']}")
def test_f_port_matches_hand_calculation(case):
    assert_matches(case["expected"], combinations.rank_package(case["input"]))


def test_f_port_unit_ranking_is_suboptimal_for_the_package():
    base = next(c for c in PORT if c["case"] == "dasar")
    result = combinations.rank_package(base["input"])
    assert result["greedy_chosen"] != result["optimal_chosen"]
    assert result["unit_ranking_suboptimal_for_package"] is True
