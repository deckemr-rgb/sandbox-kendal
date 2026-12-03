"""A single local worker guarded by an OS lock for the runtime directory."""

from contextlib import contextmanager
import logging
import os
import sqlite3
from threading import Event, Thread

from .compute import build_result
from .store import ApiError

LOG = logging.getLogger(__name__)


@contextmanager
def _exclusive_worker(path):
    # The OS releases this lock if the process exits between claim and commit.
    with path.open("a+b") as handle:
        handle.seek(0)
        if os.name == "nt":
            import msvcrt

            lock = lambda: msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
            unlock = lambda: msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
        else:
            import fcntl

            lock = lambda: fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
            unlock = lambda: fcntl.flock(handle, fcntl.LOCK_UN)
        try:
            lock()
        except OSError as error:
            raise RuntimeError("A worker already owns this runtime directory") from error
        try:
            yield
        finally:
            unlock()


class Worker:
    def __init__(self, store):
        self.store = store
        self.stopped = Event()
        self.wake = Event()
        self.thread = Thread(target=self._loop, name="sandbox-worker", daemon=True)

    @property
    def healthy(self):
        return self.thread.is_alive()

    @contextmanager
    def _serve(self):
        with _exclusive_worker(self.store.root / "worker.lock"):
            self.store.recover()
            self.thread.start()
            try:
                yield self
            finally:
                self.stopped.set()
                self.wake.set()
                self.thread.join()

    def __enter__(self):
        self.lifecycle = self._serve()
        return self.lifecycle.__enter__()

    def __exit__(self, *exc):
        return self.lifecycle.__exit__(*exc)

    def notify(self):
        self.wake.set()

    def _retry_busy(self, operation, *args):
        while True:
            try:
                return operation(*args)
            except sqlite3.OperationalError as error:
                code = getattr(error, "sqlite_errorcode", 0) & 0xff
                if code not in (sqlite3.SQLITE_BUSY, sqlite3.SQLITE_LOCKED):
                    raise
                if self.stopped.wait(0.25):
                    return None

    def _loop(self):
        try:
            while not self.stopped.is_set():
                self.wake.clear()
                job = self._retry_busy(self.store.claim)
                if job is None:
                    self.wake.wait(0.5)
                else:
                    self._execute(job)
        except sqlite3.Error:
            LOG.error("The Sandbox worker stopped after a SQLite storage error")

    def _execute(self, job):
        run_id, claim_id = job["run_id"], job["claim_id"]
        try:
            if job["payload"]["code_ref"] != self.store.code_ref:
                raise ApiError(409, "pinned_code_unavailable", "Jalankan kembali dengan versi kode asal.",
                               run_id=run_id)
            result = build_result(job)
        except ApiError as error:
            outcome = (self.store.fail, dict(error.body, run_id=run_id))
        except PermissionError:
            error = ApiError(403, "evidence_export_blocked", "Izin ekspor bukti belum tersedia.", run_id=run_id)
            outcome = (self.store.fail, error.body)
        except Exception:
            LOG.error("Run failed: %s", run_id)
            error = ApiError(500, "run_failed", "Paket hasil tidak dapat disimpan.", run_id=run_id)
            outcome = (self.store.fail, error.body)
        else:
            outcome = (self.store.finish, result)
        operation, value = outcome
        self._retry_busy(operation, run_id, claim_id, value)
