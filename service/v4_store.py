"""Penyimpanan append-only API v4 (SQLite). Revisi = baris baru; UPDATE dan DELETE dilarang oleh trigger.

Satu tabel `records(seq, kind, key, revision, request_hash, payload, at)` dengan UNIQUE(kind, key, revision).
Antrean tugas panjang (diagnosis, koleksi) memakai kind `job:<jenis>`: status queued -> running -> done/failed
masing-masing baris baru, sehingga restart pekerja memulihkan tugas yang belum selesai dari revisi terakhir.
Anonimisasi tercatat memakai `anonymize` (baris baru bertanda, isi asli tidak diubah secara diam-diam: pemilik
data memutuskan prosedur penghapusan fisik di luar aplikasi).
"""

from datetime import datetime, timedelta, timezone
import json
import sqlite3
from threading import RLock

from kendal.contract import canonical_json

from .store import ApiError

WIB = timezone(timedelta(hours=7))
JOB_LEASE_SECONDS = 300  # pekerjaan running lebih lama dari ini dianggap macet dan boleh diklaim ulang
SCHEMA = """
CREATE TABLE IF NOT EXISTS records (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    key TEXT NOT NULL,
    revision INTEGER NOT NULL,
    request_hash TEXT,
    payload TEXT NOT NULL,
    at TEXT NOT NULL,
    UNIQUE(kind, key, revision)
);
CREATE INDEX IF NOT EXISTS records_kind_key ON records(kind, key, revision);
CREATE INDEX IF NOT EXISTS records_hash ON records(kind, request_hash);
CREATE TRIGGER IF NOT EXISTS records_no_update BEFORE UPDATE ON records
BEGIN SELECT RAISE(ABORT, 'records bersifat append-only'); END;
CREATE TRIGGER IF NOT EXISTS records_no_replace BEFORE INSERT ON records
WHEN EXISTS (SELECT 1 FROM records WHERE kind=NEW.kind AND key=NEW.key AND revision=NEW.revision)
BEGIN SELECT RAISE(ABORT, 'records bersifat append-only: INSERT OR REPLACE ditolak'); END;
CREATE TRIGGER IF NOT EXISTS records_no_delete BEFORE DELETE ON records
BEGIN SELECT RAISE(ABORT, 'records bersifat append-only'); END;
"""


def now():
    return datetime.now(WIB).isoformat(timespec="seconds")


def _dump(value):
    text = canonical_json(value)
    return text.decode("utf-8") if isinstance(text, bytes) else text


class V4Store:
    def __init__(self, root):
        self.path = f"{root}/kendal-v4.sqlite"
        self._lock = RLock()
        self._ready = False

    def _connect(self):
        db = sqlite3.connect(self.path, timeout=15, isolation_level=None)
        db.row_factory = sqlite3.Row
        return db

    def initialize(self):
        with self._lock:
            if not self._ready:
                db = self._connect()
                try:
                    db.execute("PRAGMA journal_mode=WAL")
                    db.executescript(SCHEMA)
                finally:
                    db.close()
                self._ready = True
        return self

    @staticmethod
    def _row(row):
        return None if row is None else {
            "seq": row["seq"], "kind": row["kind"], "key": row["key"], "revision": row["revision"],
            "request_hash": row["request_hash"], "payload": json.loads(row["payload"]), "at": row["at"]}

    def _query(self, sql, args=()):
        self.initialize()
        db = self._connect()
        try:
            return [self._row(row) for row in db.execute(sql, args)]
        finally:
            db.close()

    def latest(self, kind, key):
        rows = self._query("SELECT * FROM records WHERE kind=? AND key=? ORDER BY revision DESC LIMIT 1",
                           (kind, key))
        return rows[0] if rows else None

    def history(self, kind, key):
        return self._query("SELECT * FROM records WHERE kind=? AND key=? ORDER BY revision", (kind, key))

    def latest_all(self, kind):
        """Revisi terakhir tiap kunci pada `kind`, berurutan menurut kunci."""
        return self._query(
            "SELECT r.* FROM records r JOIN (SELECT key, MAX(revision) AS m FROM records WHERE kind=? GROUP BY key) x "
            "ON r.key=x.key AND r.revision=x.m WHERE r.kind=? ORDER BY r.key", (kind, kind))

    def by_hash(self, kind, request_hash):
        rows = self._query("SELECT * FROM records WHERE kind=? AND request_hash=? ORDER BY seq LIMIT 1",
                           (kind, request_hash))
        return rows[0] if rows else None

    def append(self, kind, key, payload, *, request_hash=None, expected_revision=None):
        """Tambah revisi baru. `expected_revision` (revisi terakhir yang dilihat pemanggil) bentrok -> 409."""
        self.initialize()
        with self._lock:
            db = self._connect()
            try:
                db.execute("BEGIN IMMEDIATE")
                row = db.execute("SELECT MAX(revision) AS m FROM records WHERE kind=? AND key=?",
                                 (kind, key)).fetchone()
                current = row["m"] or 0
                if expected_revision is not None and expected_revision != current:
                    db.execute("ROLLBACK")
                    raise ApiError(409, "revision_conflict", "Revisi sudah berubah.",
                                   {"expected_revision": "stale"})
                revision = current + 1
                at = now()
                db.execute("INSERT INTO records(kind,key,revision,request_hash,payload,at) VALUES(?,?,?,?,?,?)",
                           (kind, key, revision, request_hash, _dump(payload), at))
                db.execute("COMMIT")
            except sqlite3.Error:
                try:
                    db.execute("ROLLBACK")
                except sqlite3.Error:
                    pass
                raise
            finally:
                db.close()
        return {"kind": kind, "key": key, "revision": revision, "payload": payload, "at": at,
                "request_hash": request_hash}

    def idempotent(self, kind, key, request_hash, build):
        """Permintaan identik mengembalikan hasil yang sama. Kunci sama dengan isi berbeda -> 409."""
        self.initialize()
        with self._lock:
            found = self.latest(kind, key)
            if found is not None:
                first = self.history(kind, key)[0]
                if first["request_hash"] != request_hash:
                    raise ApiError(409, "idempotency_conflict", "Kunci idempotensi dipakai untuk isi lain.",
                                   {"idempotency_key": "conflict"})
                return found, False
            self.append(kind, key, build(), request_hash=request_hash)
            return self.latest(kind, key), True

    # -- antrean ---------------------------------------------------------------------------
    def claim(self, kind, key, *, lease_seconds=JOB_LEASE_SECONDS, clock=None):
        """Klaim atomik satu pekerjaan: tambah revisi `running` dengan expected_revision; hanya satu pemenang.

        Mengembalikan baris klaim, atau None bila tidak ada pekerjaan, sudah selesai, sedang dikerjakan pihak lain
        (running dalam lease), atau klaim kalah balapan.
        """
        row = self.latest(kind, key)
        if row is None:
            return None
        payload = row["payload"]
        state = payload.get("job_status")
        if state == "running":
            started = datetime.fromisoformat(payload.get("claimed_at") or row["at"])
            current = clock() if clock else datetime.now(WIB)
            if (current - started).total_seconds() <= lease_seconds:
                return None
        elif state != "queued":
            return None
        stamp = (clock() if clock else datetime.now(WIB)).isoformat(timespec="seconds")
        claimed = dict(payload, job_status="running", claimed_at=stamp)
        if "status" in payload:
            claimed["status"] = "running"
        try:
            return self.append(kind, key, claimed, expected_revision=row["revision"])
        except ApiError:
            return None

    def pending(self, kind):
        """Tugas yang revisi terakhirnya masih queued/running (pemulihan setelah restart)."""
        return [row for row in self.latest_all(kind) if row["payload"].get("job_status") in ("queued", "running")]

    def anonymize(self, kind, key, fields, reason):
        """Catatan anonimisasi: revisi baru dengan bidang dikosongkan; revisi lama tetap (jejak audit)."""
        current = self.latest(kind, key)
        if current is None:
            raise ApiError(404, "record_not_found", "Rekaman tidak ditemukan.")
        payload = {k: (None if k in fields else v) for k, v in current["payload"].items()}
        payload["anonymized"] = {"fields": sorted(fields), "reason": reason, "at": now()}
        return self.append(kind, key, payload, expected_revision=current["revision"])
