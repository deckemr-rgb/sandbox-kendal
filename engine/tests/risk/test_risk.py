from copy import deepcopy
from dataclasses import replace
from decimal import Decimal

import pytest

from kendal import activity, finance
from kendal.contract import Context, assumption, fixture, metric, module_result
from kendal.risk import run

FACTORS = {
    "capex_multiplier", "operation_delay_years", "demand_multiplier", "fx_multiplier",
    "sedimentation_multiplier", "local_content", "coastal_risk_multiplier",
}


def context():
    demo = fixture("demo")
    return Context(demo["project"], demo["scenarios"][4], demo["scenarios"][0],
                   demo["snapshot"], demo["inputs"])


def hand_evaluator(ctx):
    data = fixture("hand")["finance"]
    capex, delay, demand, fx, sediment, local, coastal = (
        Decimal(str(assumption(ctx, name)))
        for name in ("capex_multiplier", "operation_delay_years", "demand_multiplier",
                     "fx_multiplier", "sedimentation_multiplier", "local_content",
                     "coastal_risk_multiplier")
    )
    capital = 100 * capex * fx
    revenue = 60 * demand - 5 * (sediment - 1) - 5 * (coastal - 1)
    rate = Decimal(data["rate"])
    value = -capital + sum(revenue / (1 + rate) ** (t + int(delay)) for t in (1, 2))
    return {"fnpv": value, "enpv": value + 10 * (local - Decimal("0.55")),
            "funding_gap": max(0, capital - Decimal(data["committed"][0]))}


def distributions():
    return {
        "draws": 512, "correlation_order": ["capex_multiplier", "demand_multiplier"],
        "correlation": [[1, -0.65], [-0.65, 1]],
        "distributions": {
            "demand_multiplier": {"kind": "uniform", "lower": 0.5, "upper": 1.5},
            "capex_multiplier": {"kind": "triangular", "lower": 0.75, "mode": 1, "upper": 1.5},
        },
    }


def test_deterministic_risk_reports_seven_sensitivities_hand_gap_and_switch_bracket():
    ctx = context()
    ctx.inputs["risk"].pop("distributions", None)
    original = deepcopy(ctx.scenario)
    seen = []

    def evaluate(case):
        seen.append(case)
        return hand_evaluator(case)

    result = run(ctx, evaluator=evaluate)["diagnostics"]
    assert result["status"] == "partial"
    assert ctx.scenario == original
    assert set(result["sensitivities"]) == FACTORS
    hand = fixture("hand")["finance"]["expected"]
    assert Decimal(result["reference"]["outcomes"]["fnpv"]) == pytest.approx(
        Decimal(hand["fnpv"]), abs=Decimal("1e-9")
    )
    assert result["reference"]["outcomes"]["funding_gap"] == hand["gap"]
    assert all(any(row["low"]["outcomes"][key] != row["high"]["outcomes"][key]
                   for key in ("fnpv", "enpv", "funding_gap"))
               for row in result["sensitivities"].values())
    thresholds = result["sensitivities"]["capex_multiplier"]["switches"]["fnpv"]
    assert any(Decimal(item["lower"]) <= Decimal("1.04132231405") <= Decimal(item["upper"])
               for item in thresholds)
    assert result["worst_tested"]["fnpv"]["case_id"] == "combined_adverse"
    assert result["monte_carlo"]["status"] == "missing_input"
    assert "DISTRIBUTIONS_MISSING" in result["monte_carlo"]["reason_codes"]
    assert any(assumption(case, "demand_multiplier") != 1 and
               assumption(case, "demand_multiplier", baseline=True)
               == assumption(case, "demand_multiplier") for case in seen)


def test_correlated_draws_repeat_for_seed_and_quantiles_have_coverage():
    ctx = context()
    ctx.inputs["risk"] = distributions()
    result = run(ctx, evaluator=hand_evaluator)["diagnostics"]["monte_carlo"]
    assert result == run(ctx, evaluator=hand_evaluator)["diagnostics"]["monte_carlo"]
    other = replace(ctx, scenario=dict(ctx.scenario, seed=77))
    assert result["outcomes"] != run(other, evaluator=hand_evaluator)["diagnostics"]["monte_carlo"]["outcomes"]
    assert result["status"] == "illustrative"
    assert result["sampled_correlation"][0][1] < -0.45
    assert result["draws"] == 512
    outcome = result["outcomes"]["fnpv"]
    assert outcome["valid_draws"] == 512
    assert [Decimal(outcome["interval"][q]) for q in ("q10", "q50", "q90")] == sorted(
        Decimal(outcome["interval"][q]) for q in ("q10", "q50", "q90")
    )
    assert 0 < Decimal(outcome["event_probability"]) < 1
    assert outcome["half_sample_interval"]["kind"] == "parameter"


@pytest.mark.parametrize("change", [
    {"correlation": [[1, 0.4], [0.1, 1]]},
    {"correlation": [[1, 1.01], [1.01, 1]]},
    {"correlation_order": ["fx_multiplier", "demand_multiplier"]},
    {"distributions": {"demand_multiplier": {"kind": "uniform", "lower": 0, "upper": 4}}},
    {"draws": 1},
])
def test_invalid_sampling_inputs_suppress_probability_and_keep_sensitivity(change):
    ctx = context()
    ctx.inputs["risk"] = {**distributions(), **change}
    result = run(ctx, evaluator=hand_evaluator)["diagnostics"]
    assert len(result["sensitivities"]) == 7
    assert result["monte_carlo"]["status"] == "failed"
    assert "outcomes" not in result["monte_carlo"]


def test_valid_singular_correlation_and_incomplete_evaluation():
    ctx = context()
    ctx.inputs["risk"] = dict(distributions(), draws=32, correlation=[[1, 1], [1, 1]])

    def only_fnpv(case):
        return {"fnpv": hand_evaluator(case)["fnpv"]}

    sampling = run(ctx, evaluator=only_fnpv)["diagnostics"]["monte_carlo"]
    assert sampling["latent_sampled_correlation"][0][1] == pytest.approx(1)
    assert sampling["outcomes"]["enpv"]["event_probability"] is None
    assert sampling["outcomes"]["enpv"]["valid_draws"] == 0


def test_finance_stub_reports_missing_outcome_and_named_stress(monkeypatch):
    monkeypatch.setattr(finance, "run", lambda case, **options: module_result(
        diagnostics={"status": "missing_input", "reason": "MODULE_STUB"}
    ))
    result = run(context())["diagnostics"]
    assert result["reference"]["outcomes"]["fnpv"] is None
    assert "FINANCE_OUTPUT_UNAVAILABLE" in result["reference"]["reason_codes"]["fnpv"]
    assert set(result["stress_tests"]) == {
        "project_delayed", "low_demand", "cost_pressure", "combined_adverse",
    }
    assert result["evaluator"]["financial_proxy"] is None


def test_runtime_finance_consumes_regenerated_activity_and_upstream_for_reference(monkeypatch):
    ctx = context()
    calls = []

    def act(case):
        token = (case.scenario["scenario_version_id"], assumption(case, "demand_multiplier"))
        return module_result(diagnostics={"status": "illustrative"}, ledger=[token])

    def fin(case, *, outcomes_only=False):
        calls.append(case)
        value = -10 * Decimal(str(assumption(case, "capex_multiplier")))
        if case.activity:
            value += Decimal(str(case.activity[0][1]))
        return module_result(metrics=[metric(case, "fnpv", value, "IDR", "finance.v1")])

    monkeypatch.setattr(activity, "run", act)
    monkeypatch.setattr(finance, "run", fin)
    reference = module_result(metrics=[metric(ctx, "fnpv", 99, "IDR", "finance.v1")])
    ctx = replace(ctx, activity=(("existing", 1),), baseline_activity=(("existing-base", 1),),
                  upstream={"finance": reference})
    result = run(ctx)["diagnostics"]
    assert result["reference"]["outcomes"]["fnpv"] == "99"
    assert result["sensitivities"]["demand_multiplier"]["low"]["outcomes"]["fnpv"] == "-10"
    assert any(case.activity and case.activity[0][1] == 0 and case.baseline_activity[0][1] == 0
               for case in calls)
    assert result["evaluator"]["name"] == "kendal.finance.run"


def test_shared_shock_outside_baseline_bounds_does_not_expand_source_range():
    ctx = context()
    row = next(a for a in ctx.baseline["assumptions"] if a["variable_id"] == "demand_multiplier")
    row["lower"] = 0.5
    result = run(ctx, evaluator=hand_evaluator)["diagnostics"]
    low = result["sensitivities"]["demand_multiplier"]["low"]
    assert low["outcomes"]["fnpv"] is None
    assert low["reason_codes"]["fnpv"] == ["BASELINE_SHOCK_OUTSIDE_ASSUMPTION_BOUNDS"]
    assert row["lower"] == 0.5


def test_auto_finance_never_evaluates_demand_with_stale_upstream_only(monkeypatch):
    ctx = context()
    monkeypatch.setattr(activity, "run", lambda case, **options: module_result(
        diagnostics={"status": "missing_input", "reason": "MODULE_STUB"}
    ))
    monkeypatch.setattr(finance, "run", lambda case, **options: module_result(
        metrics=[metric(case, "fnpv", 1, "IDR", "finance.v1")]
    ))
    ctx = replace(ctx, upstream={
        "activity": module_result(diagnostics={"status": "illustrative"}, ledger=[{"physical": True}])
    })
    result = run(ctx)["diagnostics"]
    assert result["reference"]["outcomes"]["fnpv"] == "1"
    low = result["sensitivities"]["demand_multiplier"]["low"]
    assert low["reason_codes"]["fnpv"] == ["ACTIVITY_RECOMPUTE_UNAVAILABLE"]

def test_same_relative_shock_retains_different_project_and_baseline_references():
    ctx = context()
    case_demand = next(a for a in ctx.scenario["assumptions"] if a["variable_id"] == "demand_multiplier")
    case_demand["value"] = 0.65
    case_demand["upper"] = 1.3

    def evaluate(case):
        return {"fnpv": Decimal(str(assumption(case, "demand_multiplier", baseline=True)))}

    result = run(ctx, evaluator=evaluate)["diagnostics"]
    assert result["reference"]["outcomes"]["fnpv"] == "1"
    assert result["sensitivities"]["demand_multiplier"]["high"]["outcomes"]["fnpv"] == "2"

def test_sampler_rejects_bounded_symmetric_but_indefinite_correlation():
    ctx = context()
    configuration = distributions()
    configuration["distributions"]["operation_delay_years"] = {
        "kind": "discrete_uniform", "lower": 0, "upper": 3,
    }
    configuration["correlation_order"].append("operation_delay_years")
    configuration["correlation"] = [[1, -0.9, -0.9], [-0.9, 1, -0.9], [-0.9, -0.9, 1]]
    ctx.inputs["risk"] = configuration
    sampling = run(ctx, evaluator=hand_evaluator)["diagnostics"]["monte_carlo"]
    assert sampling["status"] == "failed"
    assert "positive semidefinite" in sampling["detail"]


def test_sampled_delay_is_discrete_and_obeys_its_parameter_support():
    ctx = context()
    ctx.inputs["risk"] = {
        "draws": 32, "correlation_order": ["operation_delay_years"], "correlation": [[1]],
        "distributions": {"operation_delay_years": {"kind": "discrete_uniform", "lower": 2, "upper": 4}},
    }

    def evaluate(case):
        delay = assumption(case, "operation_delay_years")
        assert type(delay) is int
        return {"fnpv": delay, "enpv": delay, "funding_gap": 0}

    sampling = run(ctx, evaluator=evaluate)["diagnostics"]["monte_carlo"]
    assert sampling["status"] == "illustrative"
    assert Decimal(sampling["outcomes"]["fnpv"]["interval"]["q10"]) >= 2
    assert Decimal(sampling["outcomes"]["fnpv"]["interval"]["q90"]) <= 4


def test_default_finance_marks_unmodeled_domain_paths_and_disallows_sampling_them(monkeypatch):
    ctx = context()
    ctx.inputs["risk"] = dict(distributions(), draws=2, correlation_order=["local_content"],
                              correlation=[[1]], distributions={
                                  "local_content": {"kind": "uniform", "lower": 0.2, "upper": 0.8},
                              })
    from kendal.risk import _Evaluation
    monkeypatch.setattr(_Evaluation, "_evaluate", lambda self, changed: (
        {metric_id: Decimal(0) for metric_id in ("fnpv", "enpv", "funding_gap")}, {}
    ))
    report = run(ctx)["diagnostics"]
    assert report["sensitivities"]["capex_multiplier"]["coverage"]["fnpv"] == "no_response_observed"
    assert report["sensitivities"]["local_content"]["status"] == "not_modeled"
    assert report["monte_carlo"]["reason_codes"] == ["DOMAIN_PATH_NOT_MODELED"]
