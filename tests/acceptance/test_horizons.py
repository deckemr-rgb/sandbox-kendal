from kendal.horizons import horizon_summary


def point(metric_id, year, value, **fields):
    return dict({
        "metric_id": metric_id, "year": year, "value": value, "geography_id": "33.24",
        "method_id": "example.v1", "unit": "FTE" if metric_id == "operation_fte" else "TEU",
        "status": "illustrative" if value is not None else "missing_input",
        "source_ids": ["test"], "assumption_ids": ["test-input"],
    }, **fields)


def test_horizon_preserves_calendar_coverage_and_stock():
    years = range(2033, 2041)
    rows = [point("throughput", year, "5") for year in years]
    rows += [point("operation_fte", year, str(year - 2030)) for year in years]
    rows.append(point("throughput", 2033, "800", geography_id="33"))
    result = horizon_summary(rows, 2033, 2040, "33.24")
    first = result[0]
    assert first["start_year"] == 2033 and first["end_year"] == 2037
    assert [row["value"] for row in first["metrics"]] == ["25", "7"]
    assert result[1]["reason_code"] == "HORIZON_TRUNCATED"
    assert result[1]["covered_years"] == 8
    assert [row["value"] for row in result[1]["metrics"]] == [None, None]
    assert [row["value"] for row in result[-1]["metrics"]] == [None, None]


def test_horizon_keeps_missing_input_and_accepts_observed_zero():
    rows = [point("throughput", y, "0" if y != 2036 else None) for y in range(2033, 2038)]
    out = horizon_summary(rows, 2033, 2061, "33.24")
    assert out[0]["metrics"][0]["value"] is None
    rows[-2]["value"] = "0"
    rows[-2]["status"] = "illustrative"
    assert horizon_summary(rows, 2033, 2061, "33.24")[0]["metrics"][0]["value"] == "0"
