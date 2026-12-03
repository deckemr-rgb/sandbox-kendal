from copy import deepcopy
from dataclasses import replace

import pytest

from kendal import forecast
from kendal.contract import Context, canonical_json, fixture


def context(history=None):
    demo = fixture("demo")
    return Context(demo["project"], demo["scenarios"][4], demo["scenarios"][0],
                   demo["snapshot"], {"forecast": {
                       "history": demo["forecast_history"] if history is None else history,
                   }})


def series(case):
    return forecast.run(case)["diagnostics"]["series"]["ton"]


def rows(values):
    return [{"year": year, "available_year": year, "target": value,
             "geography_id": "33.24", "evidence_class": "synthetic"}
            for year, value in enumerate(values, 2026 - len(values))]


def test_demo_has_repeatable_backtest_and_projections():
    case = context()
    result = forecast.run(case)
    assert canonical_json(result) == canonical_json(forecast.run(case))
    ton = result["diagnostics"]["series"]["ton"]
    card = ton["model_card"]
    assert card["observations"] == 40
    assert card["forecast_origin"] == "2025-12-31"
    assert card["geographic_holdout"] == "unavailable"
    assert set(card["scores"]) == {"naive", "trend", "ridge"}
    assert all(score["folds"] >= 6 for score in card["scores"].values())
    assert card["scores"]["naive"]["mae"] > 0
    assert card["scores"]["ridge"]["skill"] is not None
    assert list(ton["annual"]) == [str(year) for year in case.years]
    assert all(fold["origin"] < f'{fold["target_year"]}-01-01'
               for fold in card["folds"])
    assert ton["annual"]["2061"]["interval"] is None


def test_late_features_and_future_revisions_do_not_change_scores_or_projection():
    case = context()
    history = deepcopy(case.inputs["forecast"]["history"])
    for row in history:
        row["features"]["oracle"] = row["target"]
        row["feature_available_years"]["oracle"] = row["year"] + 1
    ton_history = [row for row in history if row["unit"] == "ton"]
    revision = dict(ton_history[-1], target=999999, revision_date="2026-01-01")
    history.extend((revision, deepcopy(ton_history[0])))
    original, amended = series(case), series(context(history))
    assert original["annual"] == amended["annual"]
    assert original["model_card"]["scores"] == amended["model_card"]["scores"]
    assert amended["model_card"]["audit"]["ignored_features"] == ["oracle", "year_index"]
    assert amended["model_card"]["audit"]["post_cutoff_vintages"] == 1
    assert amended["model_card"]["audit"]["duplicates_collapsed"] == 1


def test_vintage_is_visible_only_after_release_and_scoring_uses_first_release():
    history = rows([100] * 40)
    revised = dict(history[20], target=900, revision_date="2010-03-20")
    history.append(revised)
    history[-2]["release_date"] = "2026-01-15"
    card = series(context(history))["model_card"]
    assert card["training_through_year"] == 2024
    folds = {fold["target_year"]: fold for fold in card["folds"]}
    assert folds[2006]["actual"] == 100
    assert folds[2010]["training_revisions"] == 0
    assert folds[2011]["training_revisions"] == 1
    assert 2025 not in folds


def test_equal_release_conflicting_observation_is_rejected():
    history = rows([80] * 30)
    history.append(dict(history[0], target=90))
    result = forecast.run(context(history))
    assert result["diagnostics"]["status"] == "failed"
    assert result["diagnostics"]["reason"] == "CONFLICTING_TARGET_VINTAGE"


@pytest.mark.parametrize("count", (4, 30))
def test_zero_target_does_not_divide_by_zero_and_uses_fallback(count):
    result = series(context(rows([0] * count)))
    card = result["model_card"]
    assert card["selected_model"] == "naive"
    assert card["fallback_reason"] == (
        "INSUFFICIENT_OBSERVATIONS" if count == 4 else "ZERO_BENCHMARK_MAE"
    )
    assert card["scores"]["ridge"]["skill"] is None
    assert result["annual"]["2026"]["value"] == "0"


def test_empty_history_gives_reasoned_nulls():
    case = context([])
    result = forecast.run(case)
    assert result["diagnostics"]["status"] == "missing_input"
    assert series(case)["annual"]["2026"]["value"] is None


def test_synthetic_autoregression_can_pass_the_ml_gate():
    history = rows([100 + 24 * (i % 2) for i in range(40)])
    card = series(context(history))["model_card"]
    assert card["selected_model"] == "ridge"
    assert card["scores"]["ridge"]["skill"] >= .05
    assert card["scores"]["ridge"]["coverage"] >= .65
    assert card["scores"]["ridge"]["interval_folds"] >= 6


def test_snapshot_cutoff_embargoes_late_dated_release_and_foreign_regions():
    history = rows([100] * 30)
    history[-1]["release_date"] = "2025-09-01"
    history.append(dict(history[-2], target=99999, geography_id="33"))
    case = context(history)
    case = replace(case, snapshot=case.snapshot | {"publication_cutoff": "2025-06-30"})
    result = series(case)
    assert result["model_card"]["forecast_origin"] == "2025-06-30"
    assert result["model_card"]["training_through_year"] == 2024
    assert result["annual"]["2026"] == {"value": "100", "interval": None, "reason_code": None}


def test_later_coarse_availability_uses_year_end_when_exact_date_is_earlier():
    history = rows([100] * 29 + [500])
    history[-1].update(year=2024, release_date="2024-12-10")
    history[-2]["target"] = 200
    case = context(history)
    case = replace(case, snapshot=case.snapshot | {"publication_cutoff": "2025-06-30"})
    result = series(case)
    assert result["model_card"]["audit"]["post_cutoff_vintages"] == 1
    assert result["model_card"]["training_through_year"] == 2024
    assert result["model_card"]["scores"]["naive"]["bias"] == pytest.approx(-100 / 17)
