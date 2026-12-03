"""Verify the local SB-99 export package for all eleven saved December cases."""
import csv
from hashlib import sha256
from html.parser import HTMLParser
import io
import json
from pathlib import Path
from urllib.request import urlopen


class TableRows(HTMLParser):
    def __init__(self):
        super().__init__()
        self.cells = None
        self.row = []
        self.rows = []

    def handle_starttag(self, tag, attrs):
        if tag == "tr":
            self.row = []
        if tag == "td":
            self.cells = []

    def handle_data(self, data):
        if self.cells is not None:
            self.cells.append(data)

    def handle_endtag(self, tag):
        if tag == "td":
            self.row.append("".join(self.cells))
            self.cells = None
        if tag == "tr" and self.row:
            self.rows.append(self.row)


def get(route):
    with urlopen("http://127.0.0.1:3040/api/" + route, timeout=180) as response:
        return response.read()


def verify(entry, code_ref):
    run_id = entry["run_id"]
    route = f"v3/kendal/runs/{run_id}/export/"
    report = json.loads(get(route + "json"))
    assert report["manifest"] == entry["manifest"] and report["manifest"]["code_ref"] == code_ref
    raw_csv, raw_html = get(route + "csv"), get(route + "html")
    for fmt, body in (("csv", raw_csv), ("html", raw_html)):
        assert sha256(body).hexdigest() == entry["exports"][fmt]
    reader = csv.reader(io.StringIO(raw_csv.decode("utf-8-sig")))
    columns, csv_rows = next(reader), list(reader)
    html = TableRows()
    html.feed(raw_html.decode("utf-8"))
    assert len(html.rows) == len(csv_rows)
    for csv_row, html_row in zip(csv_rows, html.rows):
        assert csv_row[0] == run_id
        for actual, expected in zip(csv_row[4:], html_row, strict=True):
            assert actual == expected or actual == "'" + expected
    fnpv = report["result"]["finance"]["metrics"]["fnpv"]["value"]
    if fnpv is not None:
        assert any(row[columns.index("metric_id")] == "fnpv" and row[columns.index("value")] == str(fnpv)
                   for row in csv_rows)
    return {"case": entry["case_id"], "run_id": run_id, "rows_exact": len(csv_rows), "stored_fnpv_idr": fnpv}


def main():
    directory = Path(__file__).resolve().parents[1] / ".evidence/dec-release"
    code_ref = json.loads(get("health"))["code_ref"]
    for name in ("snapshot", "program"):
        (directory / f"{name}-manifest.json").write_bytes(get("v3/kendal/" + name))
    cases = json.loads((directory / "program-runs.json").read_bytes())
    assert len(cases) == 11
    verified = [verify(case, code_ref) for case in cases]
    (directory / "parity.json").write_text(json.dumps(verified, indent=2), encoding="utf-8")
    print(sum(row["rows_exact"] for row in verified), "rows across", len(cases), "comparisons", code_ref)


if __name__ == "__main__":
    main()
