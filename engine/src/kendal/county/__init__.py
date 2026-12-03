"""Public entry point for the county scenario engine."""

from decimal import localcontext

from .financial import confirmed_deficit, sensitivity, summarize, switches
from .forecast import forecast
from .policy import policy
from .projection import annual_projection, delta_projection, operation_windows, source_ids, with_sources
from .spatial import SpatialBasis, spatial_projection


def _compare(baseline, before, scenario, basis):
    before_sources = source_ids(baseline)
    after_sources = source_ids(scenario)
    sources = source_ids(baseline, scenario)
    after = annual_projection(scenario)
    deltas = delta_projection(before, after)
    summary, ledger = summarize(baseline, before, scenario, after)
    spatial, geo_audit = spatial_projection(basis, baseline, before, scenario, after, deltas, sources)
    forecast_result, intervals = forecast(scenario, before, deltas, sources)
    funding_year = scenario["inputs"]["funding_year"]
    financing = [
        {"year": row["year"], **with_sources({k: v for k, v in row.items() if k != "year"}, after_sources)}
        for row in ledger
    ]

    return {
        "scenario_ref": scenario["scenario_ref"],
        "annual": [
            {"year": year, "values": with_sources(row, sources),
             "baseline_values": with_sources(before[year], before_sources),
             "scenario_values": with_sources(after[year], after_sources)}
            for year, row in deltas.items()
        ],
        "spatial": spatial,
        "summary": summary,
        "horizons": operation_windows(scenario, deltas, sources),
        "policy": policy(summary),
        "forecast": forecast_result,
        "reconciliation": {
            "geography": geo_audit,
            "financing": financing,
            "funding_evidence": with_sources(confirmed_deficit(ledger), after_sources),
            "financial_basis": {
                "currency": scenario["currency"],
                "price_mode": scenario["price_mode"],
                "real_base_year": scenario["real_base_year"],
                "returns": "incremental_unlevered_investment_cashflow",
                "funding": "standalone_option_cashflow_with_dated_commitment",
                "opening_cash": "0",
                "cashflow_formula": "revenue - capex - opex - annual_mitigation_cost",
                "funding_year": funding_year,
                "funding_beyond_calendar": funding_year is not None and funding_year > scenario["end_year"],
            },
            "net_va_components": ["direct_va", "supplier_va", "public_alternative_va"],
            "demand_variable_inputs": ["revenue_idr", "direct_va_idr", "procurement_idr", "activity_units"],
            "sensitivity": sensitivity(baseline, before, scenario),
            "switches": switches(baseline, before, scenario, after),
            "intervals": intervals,
        },
    }


def run(baseline: dict, alternatives: list[dict], geography: dict) -> list[dict]:
    """Compute comparable annual, spatial, financial and policy results from pinned inputs."""
    with localcontext() as arithmetic:
        arithmetic.prec = 100
        basis = SpatialBasis.from_geography(geography, baseline["village_id"])
        before = annual_projection(baseline)
        return [_compare(baseline, before, scenario, basis) for scenario in alternatives]
