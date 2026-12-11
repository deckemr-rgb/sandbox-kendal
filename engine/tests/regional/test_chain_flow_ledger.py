"""Tes KS-25: buku besar aliran, jalur pengadaan/penggunaan layanan, sambungan ke Tipe I. Data sintetis."""
from decimal import Decimal

import pytest
from kendal.regional import chain, flow_ledger
from kendal.regional.flow_ledger import CrossStageSumForbidden, FlowLedger, FlowLedgerError

BASE = {"channel": "procurement", "spend": "12000000000", "local_share": "0.6", "supplier_share": "0.4",
        "wage_share": "0.25", "local_spend_share": "0.6", "price_year": "synthetic", "scenario_version_id": "T1"}


def test_chain_is_reconciled_and_labelled_illustrative():
    result = chain.run_flows(BASE)
    assert result["reconciliation"] == {"ok": True, "problems": [], "roots": 1, "entries": 4}
    assert result["illustrative"] is True and result["status"] == "ok"
    assert result["values"]["worker_spending_local"] == "432000000"


def test_empty_spend_is_missing_not_zero():
    for blank in (None, "", "  "):
        result = chain.run_flows({**BASE, "spend": blank})
        assert result["status"] == "missing_input" and result["values"] == {} and result["flows"] == []
        assert "BELANJA_KOSONG" in result["reason_codes"]
    absent = dict(BASE)
    del absent["spend"]
    assert chain.run_flows(absent)["status"] == "missing_input"


def test_confirmed_zero_spend_gives_zero_in_every_flow():
    result = chain.run_flows({**BASE, "spend": "0"})
    assert result["status"] == "ok" and result["confirmed_zero"] is True
    assert set(result["values"].values()) == {"0"}
    assert [flow["value"] for flow in result["flows"]] == ["0"] * 4


def test_operation_channel_is_annual_and_separate_from_construction():
    construction = chain.run_flows(BASE)
    operation = chain.run_flows({**BASE, "channel": "operation", "scenario_version_id": "T1op"})
    assert operation["flows"][0]["channel"] == "operation" and operation["flows"][0]["period"] == "tahunan"
    with pytest.raises(CrossStageSumForbidden) as caught:
        flow_ledger.sum_flows([construction["flows"][0], operation["flows"][0]])
    assert caught.value.code == "cross_stage_sum_forbidden" and caught.value.status == 422


def test_sum_across_channels_is_forbidden_but_same_stage_is_allowed():
    saving = chain.run_flows({"channel": "user_saving", "visits_per_year": "10", "saving_per_visit": "5",
                              "local_share": "0.5"})
    procurement = chain.run_flows(BASE)
    with pytest.raises(CrossStageSumForbidden):
        flow_ledger.sum_flows([procurement["flows"][0], saving["flows"][0]])
    assert flow_ledger.sum_flows([procurement["flows"][1]]) == "2880000000"


def test_sum_rejects_chain_steps_parent_child_and_duplicates_but_accepts_siblings():
    flows = chain.run_flows(BASE)["flows"]
    for subset in (flows, flows[:2], [flows[0], flows[3]], [flows[1], flows[1]], [flows[2], flows[2]]):
        with pytest.raises(CrossStageSumForbidden) as caught:
            flow_ledger.sum_flows(subset)
        assert caught.value.code == "cross_stage_sum_forbidden" and caught.value.status == 422
    messages = {}
    for name, subset in (("child", flows[:2]), ("duplicate", [flows[1], flows[1]])):
        with pytest.raises(CrossStageSumForbidden) as caught:
            flow_ledger.sum_flows(subset)
        messages[name] = str(caught.value)
    assert "turunan" in messages["child"] and "duplikat" in messages["duplicate"]
    ledger = FlowLedger()
    common = dict(scenario_version_id="S", phase_id="konstruksi", channel="procurement", from_geo="a", to_geo="b",
                  payer="x", payee="y", period="konstruksi")
    ledger.add("S-1", ratio="0.5", base_value="100", **common)
    ledger.add("S-2", ratio="0.2", parent_flow_id="S-1", **common)
    ledger.add("S-3", ratio="0.3", parent_flow_id="S-1", **common)
    siblings = [entry for entry in ledger.entries if entry["flow_id"] in ("S-2", "S-3")]
    assert flow_ledger.sum_flows(siblings) == "25"
    ledger.add("S-4", ratio="0.5", parent_flow_id="S-2", **common)
    cousins = [entry for entry in ledger.entries if entry["flow_id"] in ("S-3", "S-4")]
    with pytest.raises(CrossStageSumForbidden, match="tahap"):
        flow_ledger.sum_flows(cousins)


def test_ledger_rejects_wrong_base_missing_parent_and_duplicates():
    ledger = FlowLedger()
    common = dict(scenario_version_id="S", phase_id="konstruksi", channel="procurement", from_geo="a", to_geo="b",
                  payer="x", payee="y", period="konstruksi")
    ledger.add("S-1", ratio="0.5", base_value="100", **common)
    with pytest.raises(FlowLedgerError):
        ledger.add("S-2", ratio="0.5", parent_flow_id="S-1", base_value="99", **common)
    with pytest.raises(FlowLedgerError):
        ledger.add("S-3", ratio="0.5", parent_flow_id="tidak-ada", **common)
    with pytest.raises(FlowLedgerError):
        ledger.add("S-1", ratio="0.5", base_value="100", **common)
    with pytest.raises(FlowLedgerError):
        ledger.add("S-4", ratio=0.5, base_value="100", **common)  # float ditolak


def test_reconcile_detects_tampered_chain():
    flows = chain.run_flows(BASE)["flows"]
    flows[1]["base_value"] = "7199999999"
    problems = {item["problem"] for item in flow_ledger.reconcile(flows)["problems"]}
    assert {"base_value_not_parent_value", "value_not_base_times_ratio"} <= problems


def test_full_decimal_precision_without_float_error():
    result = chain.run_flows({**BASE, "spend": "0.1", "local_share": "0.3", "supplier_share": "0.3"})
    assert result["values"]["procurement_contract_local"] == "0.03"
    assert result["values"]["supplier_orders_local"] == "0.009"


def test_share_out_of_range_is_rejected():
    with pytest.raises(FlowLedgerError):
        chain.run_flows({**BASE, "local_share": "1.2"})


def test_service_use_is_independent_and_range_is_labelled_sensitivity():
    data = {"channel": "user_saving", "visits_per_year": "3000", "saving_per_visit": "6000",
            "volume_range": ["0.8", "1.2"], "local_share": "0.5"}
    result = chain.run_flows(data)
    assert result["values"]["range_kind"] == "sensitivity" and "bukan interval" in result["values"]["range_label"]
    assert result["flows"][1]["parent_flow_id"] == result["flows"][0]["flow_id"]
    assert result["reconciliation"]["ok"] and result["input_origin"] == "asumsi_analis"
    assert result["eligible_for_site_comparison"] is False
    assert chain.run_flows({**data, "local_share": "0"})["values"]["local_spend_per_year"] == "0"


def test_service_use_derived_from_diagnosis_differs_per_site():
    def run(people, minutes):
        return chain.run_flows({"channel": "user_saving", "additional_people_served": people, "visits_per_capita": "2",
                                "travel_time_saving_min": minutes, "cost_per_minute": "100", "direct_cost": "1000",
                                "local_share": "0.5", "evidence_ids": ["e1"]})
    site_a, site_b = run("100", "10"), run("100", "20")
    assert site_a["values"]["saving_per_year"] == "400000"  # 100*2 kunjungan x (10*100+1000)
    assert site_b["values"]["saving_per_year"] == "600000"
    assert site_a["eligible_for_site_comparison"] is True and site_a["illustrative"] is False


def test_service_use_missing_inputs_are_not_zero():
    result = chain.run_flows({"channel": "user_saving", "visits_per_year": "3000", "local_share": "0.5"})
    assert result["status"] == "missing_input" and "saving_per_visit" in result["missing_fields"]


def test_unknown_channel_is_rejected():
    with pytest.raises(FlowLedgerError):
        chain.run_flows({"channel": "lain"})


def test_type_i_demand_bridge_feeds_existing_model_without_changing_it():
    from kendal.regional.type_i import TypeI
    config = {"kendal_share": ["0.5", "0.5"], "jateng_share": ["0.8", "0.8"]}
    model = TypeI.from_config(config, [[Decimal("1.2"), Decimal("0.1")], [Decimal("0.1"), Decimal("1.1")]])
    demands = chain.type_i_demands(chain.run_flows(BASE))
    assert demands == [("capex", Decimal("7200000000"), "kendal")]
    direct, indirect = model.impact(demands)
    assert sum(direct["kendal"]) == Decimal("7200000000")
    assert chain.type_i_demands(chain.run_flows({**BASE, "spend": ""})) == []
