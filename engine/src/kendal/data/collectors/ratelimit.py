"""Pembatas laju LINTAS PROSES per domain (KS-10).

Catatan desain
--------------
Kebutuhan: tidak lebih dari satu permintaan aktif per domain di SEMUA proses (BPS dan OSM
dipakai lebih dari satu kolektor), dan jeda minimal antarpermintaan per domain. Keduanya
ditegakkan oleh satu berkas per domain, ``SANDBOX_DATA_DIR/.kunci/<domain>.lock``.

Pilihan penguncian. Tiga opsi ditimbang:

1. ``O_EXCL`` (berkas dibuat = kunci dipegang) dengan batas usang. Ditolak: proses yang mati
   meninggalkan berkas, sehingga perlu tebakan kapan kunci "usang". Tebakan yang terlalu
   pendek memecah eksklusi, yang terlalu panjang menahan kolektor lain, dan PID dapat dipakai
   ulang. Ini rapuh pada Windows tempat proses sering dimatikan lewat tugas latar.
2. ``msvcrt.locking`` pada Windows (kunci byte-range, ``LK_NBLCK``) dan ``fcntl.flock`` pada
   POSIX. Kunci milik handle berkas di tingkat OS: dilepas otomatis saat handle ditutup atau
   proses berakhir (termasuk bila mati paksa), dan menolak handle lain, juga dalam proses
   yang sama. Tidak ada stempel usang. Dipilih.
3. ``portalocker`` atau pustaka lain. Ditolak: bukan bagian ``requirements.lock.txt``.

Berkas ``.lock`` dikunci pada satu byte di offset 0. Keadaan jeda disimpan sebagai JSON
berlebar tetap mulai offset 8 (di luar byte yang dikunci, jadi tidak pernah bentrok dengan
kunci itu sendiri) dan hanya dibaca atau ditulis oleh pemegang kunci:
``{"last_request": <detik epoch akhir permintaan terakhir>, "not_before": <detik epoch>}``.

Urutan ``DomainLimiter.lock``: buka berkas, ulangi percobaan kunci tak-memblokir sambil
``sleep(poll_interval)`` sampai berhasil (atau ``LockTimeout``), baca keadaan, tidur sampai
``max(last_request + min_interval, not_before)`` sambil MASIH memegang kunci (jadi proses
lain tidak menyela jeda), serahkan ``Permit``. Pada keluar blok, termasuk karena pengecualian,
keadaan baru ditulis (``last_request`` = sekarang; ``not_before`` bila pemanggil menaruhnya di
``permit.not_before``, mis. akibat 429/503) lalu kunci dilepas dan berkas ditutup.

``clock`` (detik epoch, bawaan ``time.time``) dan ``sleep`` dapat disuntik sehingga tes
berjalan cepat dan deterministik. Nama domain dibersihkan menjadi nama berkas aman.
"""

import contextlib
import errno
from dataclasses import dataclass
import json
import os
import re
import sys
import time

from .base import resolve_data_dir

_STATE_OFFSET = 8
_STATE_WIDTH = 256
_BUSY_ERRNOS = {errno.EACCES, errno.EAGAIN, errno.EDEADLK}
_SAFE_DOMAIN = re.compile(r"[^a-z0-9.-]+")

if sys.platform == "win32":
    import msvcrt

    def _try_lock(fd):
        os.lseek(fd, 0, os.SEEK_SET)
        try:
            msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
        except OSError as error:
            if error.errno in _BUSY_ERRNOS:
                return False
            raise
        return True

    def _unlock(fd):
        os.lseek(fd, 0, os.SEEK_SET)
        msvcrt.locking(fd, msvcrt.LK_UNLCK, 1)
else:  # pragma: no cover - dipakai pada POSIX
    import fcntl

    def _try_lock(fd):
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as error:
            if error.errno in _BUSY_ERRNOS:
                return False
            raise
        return True

    def _unlock(fd):
        fcntl.flock(fd, fcntl.LOCK_UN)


class LockTimeout(TimeoutError):
    """Kunci domain tidak diperoleh dalam batas waktu."""


@dataclass
class Permit:
    """Izin satu permintaan aktif pada domain. ``not_before`` dapat diisi pemanggil."""

    domain: str
    min_interval: float
    waited_lock: float
    waited_delay: float
    last_request: float | None
    not_before: float | None = None

    @property
    def waited(self):
        return self.waited_lock + self.waited_delay


def domain_key(domain):
    """Ubah nama domain menjadi nama berkas aman (huruf kecil, tanpa pemisah path)."""
    key = _SAFE_DOMAIN.sub("_", str(domain).strip().lower()).strip("._")
    if not key:
        raise ValueError("Nama domain kosong")
    return key


def _read_state(fd):
    os.lseek(fd, _STATE_OFFSET, os.SEEK_SET)
    raw = os.read(fd, _STATE_WIDTH * 2).strip(b" \x00\r\n")
    if not raw:
        return {}
    try:
        state = json.loads(raw)
    except ValueError:
        return {}
    return state if isinstance(state, dict) else {}


def _write_state(fd, state):
    data = json.dumps(state, sort_keys=True, separators=(",", ":")).encode("ascii")
    if len(data) > _STATE_WIDTH:
        raise ValueError("Keadaan pembatas laju terlalu besar")
    os.lseek(fd, _STATE_OFFSET, os.SEEK_SET)
    os.write(fd, data.ljust(_STATE_WIDTH))


class DomainLimiter:
    """Pembatas laju per domain lintas proses. Lihat docstring modul."""

    def __init__(self, data_dir=None, *, clock=time.time, sleep=time.sleep, poll_interval=0.05):
        self.data_dir = resolve_data_dir(data_dir)
        self.clock = clock
        self.sleep = sleep
        self.poll_interval = poll_interval

    @property
    def lock_dir(self):
        return self.data_dir / ".kunci"

    def path_for(self, domain):
        return self.lock_dir / f"{domain_key(domain)}.lock"

    @contextlib.contextmanager
    def lock(self, domain, *, min_interval=0.0, timeout=None):
        """Pegang kunci domain, patuhi jeda, dan lepas pada keluar blok atau pengecualian."""
        path = self.path_for(domain)
        path.parent.mkdir(parents=True, exist_ok=True)
        fd = os.open(path, os.O_RDWR | os.O_CREAT | getattr(os, "O_BINARY", 0))
        try:
            started = self.clock()
            deadline = None if timeout is None else started + timeout
            while not _try_lock(fd):
                if deadline is not None and self.clock() >= deadline:
                    raise LockTimeout(f"Kunci domain {domain} tidak diperoleh dalam {timeout} detik")
                self.sleep(self.poll_interval)
            try:
                locked_at = self.clock()
                state = _read_state(fd)
                last = state.get("last_request")
                not_before = state.get("not_before")
                due = max(
                    (last + min_interval) if isinstance(last, (int, float)) else float("-inf"),
                    not_before if isinstance(not_before, (int, float)) else float("-inf"),
                )
                wait = max(0.0, due - locked_at) if due != float("-inf") else 0.0
                if wait > 0:
                    self.sleep(wait)
                permit = Permit(
                    domain=domain_key(domain), min_interval=min_interval,
                    waited_lock=locked_at - started, waited_delay=wait,
                    last_request=last if isinstance(last, (int, float)) else None,
                )
                try:
                    yield permit
                finally:
                    _write_state(fd, {
                        "last_request": self.clock(),
                        "not_before": permit.not_before if permit.not_before is not None else 0,
                    })
            finally:
                _unlock(fd)
        finally:
            os.close(fd)


def default_limiter(data_dir=None):
    return DomainLimiter(data_dir)


__all__ = ["DomainLimiter", "LockTimeout", "Permit", "domain_key", "default_limiter"]
