from copy import deepcopy
from decimal import Decimal

import pytest

from kendal.contract import (
    Context, canonical_hash, fixture, metric, validate, validate_ledger,
    scenario_errors,
)


def test_demo_and_mock_validate():
    demo = fixture("demo")
    validate("DatasetSnapshot", demo["snapshot"])
    validate("ProjectSpec", demo["project"])
    for scenario in demo["scenarios"]:
        validate("ScenarioSpec", scenario)
        assert not scenario_errors(scenario)
    assert demo["snapshot"]["manifest_hash"] == canonical_hash({
        key: value for key, value in demo["snapshot"].items() if key != "manifest_hash"
    })
    mock = fixture("api")
    for name, key in [
        ("ScenarioSubmission", "scenario_request"),
        ("ScenarioSpec", "scenario_response"),
        ("RunSubmission", "run_request"),
        ("RunState", "run_response"),
        ("ComparisonBundle", "comparison_response"),
        ("Error", "error_response"),
    ]:
        validate(name, mock[key])


def test_null_zero_money_and_duplicate_allocation():
    demo = fixture("demo")
    context = Context(demo["project"], demo["scenarios"][4], demo["scenarios"][0],
                      demo["snapshot"], demo["inputs"])
    zero = metric(context, "fnpv", Decimal("0.000"), "IDR", "finance.v1")
    assert zero["value"] == "0" and zero["status"] == "illustrative"
    missing = metric(context, "fnpv", None, "IDR", "finance.v1", reason_codes=["INPUT_MISSING"])
    assert missing["value"] is None and missing["status"] == "missing_input"
    validate("MetricPoint", zero)
    validate("MetricPoint", missing)
    invalid = dict(zero, value=None)
    with pytest.raises(ValueError):
        validate("MetricPoint", invalid)
    with pytest.raises(ValueError, match="duplicate"):
        validate_ledger(fixture("variants")["duplicate_allocation"])


def test_field_validation_and_hash_order():
    scenario = deepcopy(fixture("demo")["scenarios"][4])
    scenario["phase_schedule"][1]["operation_year"] = 2028
    scenario["assumptions"][0]["value"] = 7
    errors = scenario_errors(scenario)
    assert "phase_schedule.1.operation_year" in errors
    assert "assumptions.0.value" in errors
    assert canonical_hash({"a": 2, "b": 3}) == canonical_hash({"b": 3, "a": 2})


def test_anchors_from_closed_form():
    hand = fixture("hand")
    finance = hand["finance"]
    d = Decimal
    npv = sum(d(cf) / (1 + d(finance["rate"])) ** t for t, cf in enumerate(finance["cashflow"]))
    irr_percent = ((d(60) + d(27600).sqrt()) / 200 - 1) * 100
    assert abs(npv - d(finance["expected"]["fnpv"])) < d("0.000000001")
    assert abs(irr_percent - d(finance["expected"]["firr_percent"])) < d("0.000000001")
    assert sum(x["quantity"] * x["factor"] for x in hand["environment"]["activities"]) == 40
