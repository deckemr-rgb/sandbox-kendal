"""Open regional economic observations from the Atlas release on this machine."""

from contextlib import closing
import math
import os
from pathlib import Path
import sqlite3

from .store import ApiError

ATLAS_DATABASE = "E:/atlas-kendal-runtime/.local/l11-rilis-web/data/atlas-rilis.db"


def regional_series(cutoff: str):
    database = Path(os.getenv("SANDBOX_ATLAS_ECONOMY_DB", ATLAS_DATABASE)).resolve()
    query = """
        SELECT i.id, i.nama, i.satuan, i.modul, v.periode, v.nilai, v.label,
               s.judul, s.penerbit, s.url, s.tanggal_rilis, a.id
        FROM nilai v
        JOIN indikator i ON v.indikator_id = i.id
        JOIN snapshot a ON a.id = v.snapshot_id
        JOIN sumber s ON s.id = v.sumber_id
        WHERE a.aktif = 1 AND v.wilayah_id = '33.24' AND s.status_izin = 'terbuka'
          AND i.modul IN ('M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M8', 'M13')
          AND (s.tanggal_rilis IS NULL OR substr(s.tanggal_rilis, 1, 10) <= ?)
        ORDER BY i.modul, i.nama, i.id, v.periode,
                 CASE v.label WHEN 'Resmi' THEN 0 WHEN 'Resmi-sementara' THEN 1 ELSE 2 END,
                 s.tanggal_rilis DESC, a.dibuat_pada DESC, a.id
    """
    try:
        with closing(sqlite3.connect(database.as_uri() + "?mode=ro", uri=True, timeout=3)) as db:
            rows = db.execute(query, (cutoff[:10],)).fetchall()
    except (OSError, sqlite3.Error):
        raise ApiError(503, "atlas_macro_series_unavailable", "Seri tambahan Atlas belum dapat dibaca.") from None
    series = {}
    for key, title, unit, module, period, value, label, source, publisher, url, release, snapshot in rows:
        if not isinstance(value, (int, float)) or not math.isfinite(value):
            continue
        item = series.setdefault(key, {"id": key, "title": title, "unit": unit, "module": module, "observations": {}})
        item["observations"].setdefault(period, {"period": period, "value": value, "label": label,
            "source": source, "publisher": publisher, "url": url, "release": release, "snapshot": snapshot})
    return {"cutoff": cutoff, "series": [item | {"observations": list(item["observations"].values())} for item in series.values()]}
