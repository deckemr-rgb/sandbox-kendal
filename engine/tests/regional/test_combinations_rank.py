"""Tes KS-25: peringkat satuan vs seluruh kombinasi. Data sintetis."""
from itertools import combinations as subsets
from fractions import Fraction

import pytest
from kendal.regional import combinations


def brute(ceiling, projects):
    best = Fraction(0)
    for size in range(len(projects) + 1):
        for group in subsets(projects, size):
            if sum(Fraction(str(p["cost"])) for p in group) <= ceiling:
                best = max(best, sum(Fraction(str(p["benefit"])) for p in group))
    return best


def test_ratios_are_exact_fractions_and_order_change_is_flagged_with_baseline():
    base = [{"id": "P1", "cost": 6, "benefit": 54}, {"id": "P2", "cost": 5, "benefit": 40},
            {"id": "P3", "cost": 4, "benefit": 31}, {"id": "P4", "cost": 3, "benefit": 15}]
    low = [dict(base[0], benefit="37.8"), *base[1:]]
    result = combinations.rank_package({"ceiling": 9, "projects": low, "baseline_projects": base})
    assert result["unit_ratio"]["P1"] == "63/10" and result["unit_ratio"]["P3"] == "31/4"
    assert result["unit_order"] == ["P2", "P3", "P1", "P4"] and result["reference_order_source"] == "baseline_projects"
    assert result["order_changed_vs_dasar"] is True
    unchanged = combinations.rank_package({"ceiling": 9, "projects": base, "baseline_projects": base})
    assert unchanged["order_changed_vs_dasar"] is False


def test_optimal_matches_independent_brute_force_and_never_below_greedy():
    projects = [{"id": f"Q{i}", "cost": c, "benefit": b} for i, (c, b) in
                enumerate([(7, 20), (3, 9), (4, 11), (5, 14), (2, 5), (6, 17)])]
    for ceiling in (5, 9, 12, 15, 40):
        result = combinations.rank_package({"ceiling": ceiling, "projects": projects})
        assert Fraction(result["optimal_benefit"]) == brute(ceiling, projects)
        assert Fraction(result["optimal_benefit"]) >= Fraction(result["greedy_benefit"])
        assert result["unit_ranking_suboptimal_for_package"] == (result["optimal_benefit"] != result["greedy_benefit"])
        assert Fraction(result["optimal_cost"]) <= ceiling


def test_empty_inputs_are_missing_not_zero_and_nothing_fits_gives_empty_package():
    assert combinations.rank_package({"projects": [{"id": "A", "cost": 1, "benefit": 1}]})["status"] == "missing_input"
    assert combinations.rank_package({"ceiling": 1, "projects": []})["status"] == "missing_input"
    result = combinations.rank_package({"ceiling": 1, "projects": [{"id": "A", "cost": 2, "benefit": 5}]})
    assert result["optimal_chosen"] == [] and result["optimal_benefit"] == "0"


def test_ties_are_deterministic_and_prefer_lower_cost():
    projects = [{"id": "A", "cost": 4, "benefit": 8}, {"id": "B", "cost": 2, "benefit": 4}, {"id": "C", "cost": 2, "benefit": 4}]
    first = combinations.rank_package({"ceiling": 4, "projects": projects})
    assert first == combinations.rank_package({"ceiling": 4, "projects": projects})
    assert first["optimal_chosen"] == ["A"] and first["unit_order"] == ["A", "B", "C"]
    pair = combinations.rank_package({"ceiling": 2, "projects": projects})
    assert pair["optimal_chosen"] == ["B"] and pair["optimal_tie_count"] == 2


def test_invalid_projects_are_rejected():
    with pytest.raises(ValueError):
        combinations.rank_package({"ceiling": 9, "projects": [{"id": "A", "cost": 0, "benefit": 1}]})
    with pytest.raises(ValueError):
        combinations.rank_package({"ceiling": 9, "projects": [{"id": "A", "cost": 1, "benefit": 1}] * 2})
    with pytest.raises(ValueError):
        combinations.rank_package({"ceiling": 9, "projects": [{"id": "A", "cost": 1.5, "benefit": 1}]})
