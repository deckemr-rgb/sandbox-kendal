import json
import multiprocessing

import pytest

from kendal.data.collectors import DomainLimiter, LockTimeout
from kendal.data.collectors.ratelimit import domain_key
from test_framework_support import (
    FakeClock, crash_worker, delay_worker, hold_worker, no_network,  # noqa: F401
)

pytestmark = pytest.mark.usefixtures("no_network")


def limiter_for(tmp_path, clock=None, **kwargs):
    clock = clock or FakeClock()
    return DomainLimiter(tmp_path, clock=clock.now, sleep=clock.sleep, **kwargs), clock


def test_berkas_kunci_ada_di_direktori_kunci_per_domain(tmp_path):
    limiter, _ = limiter_for(tmp_path)
    with limiter.lock("kendalkab.bps.go.id"):
        pass
    assert (tmp_path / ".kunci" / "kendalkab.bps.go.id.lock").is_file()


def test_nama_domain_dibersihkan_dan_tidak_keluar_dari_direktori_kunci(tmp_path):
    limiter, _ = limiter_for(tmp_path)
    assert domain_key("Data.Kendalkab.go.id") == "data.kendalkab.go.id"
    for hostile in ("../../evil", "a/b\\c", "host:8080"):
        assert limiter.path_for(hostile).parent == tmp_path / ".kunci"
    with pytest.raises(ValueError):
        domain_key("///")


def test_permintaan_pertama_tidak_menunggu_dan_kedua_menunggu_sisa_jeda(tmp_path):
    limiter, clock = limiter_for(tmp_path)
    with limiter.lock("a.example", min_interval=2.0) as first:
        assert first.waited == 0 and first.last_request is None
    assert clock.sleeps == []
    clock.advance(0.5)
    with limiter.lock("a.example", min_interval=2.0) as second:
        assert second.waited_delay == pytest.approx(1.5)
    assert clock.sleeps == [pytest.approx(1.5)]


def test_jeda_sudah_lewat_tidak_menunggu(tmp_path):
    limiter, clock = limiter_for(tmp_path)
    with limiter.lock("a.example", min_interval=2.0):
        pass
    clock.advance(2.0)
    with limiter.lock("a.example", min_interval=2.0):
        pass
    assert clock.sleeps == []


def test_jeda_antardomain_terpisah(tmp_path):
    limiter, clock = limiter_for(tmp_path)
    with limiter.lock("a.example", min_interval=10.0):
        pass
    with limiter.lock("b.example", min_interval=10.0):
        pass
    assert clock.sleeps == []


def test_not_before_dari_backoff_ditaati_proses_berikutnya(tmp_path):
    limiter, clock = limiter_for(tmp_path)
    with limiter.lock("a.example", min_interval=2.0) as permit:
        permit.not_before = clock.now() + 30
    with limiter.lock("a.example", min_interval=2.0):
        pass
    assert clock.sleeps == [pytest.approx(30.0)]
    with limiter.lock("a.example", min_interval=2.0):
        pass
    assert clock.sleeps[-1] == pytest.approx(2.0)


def test_kunci_dilepas_saat_pengecualian(tmp_path):
    limiter, _ = limiter_for(tmp_path)
    with pytest.raises(RuntimeError):
        with limiter.lock("a.example"):
            raise RuntimeError("permintaan gagal")
    with limiter.lock("a.example", timeout=0.2):
        pass


def test_satu_permintaan_aktif_per_domain_bahkan_dalam_satu_proses(tmp_path):
    limiter, clock = limiter_for(tmp_path)
    with limiter.lock("a.example"):
        with pytest.raises(LockTimeout):
            with limiter.lock("a.example", timeout=1.0):
                pytest.fail("kunci domain ganda tidak boleh diberikan")
        # domain lain tetap bebas selagi a.example dipegang
        with limiter.lock("b.example", timeout=1.0):
            pass
    assert clock.sleeps and all(s == limiter.poll_interval for s in clock.sleeps)


def test_keadaan_rusak_tidak_menjatuhkan_pembatas(tmp_path):
    limiter, _ = limiter_for(tmp_path)
    with limiter.lock("a.example"):
        pass
    path = limiter.path_for("a.example")
    data = bytearray(path.read_bytes())
    data[8:] = b"{rusak" + b" " * 10
    path.write_bytes(bytes(data))
    with limiter.lock("a.example", min_interval=2.0):
        pass


def test_dua_proses_tidak_pernah_memegang_kunci_domain_bersamaan(tmp_path):
    ctx = multiprocessing.get_context("spawn")
    trace = tmp_path / "jejak.txt"
    start = ctx.Event()
    workers = [
        ctx.Process(target=hold_worker, args=(tmp_path, "bps.example", trace, 0.05, 4, start))
        for _ in range(2)
    ]
    for worker in workers:
        worker.start()
    start.set()
    for worker in workers:
        worker.join(120)
        assert worker.exitcode == 0
    events = [line.split() for line in trace.read_text(encoding="utf-8").splitlines()]
    assert len(events) == 16
    assert {pid for _, pid in events} and len({pid for _, pid in events}) == 2
    # Selang-seling ketat masuk/keluar oleh proses yang sama = tidak pernah bersamaan.
    for (kind_in, pid_in), (kind_out, pid_out) in zip(events[0::2], events[1::2]):
        assert (kind_in, kind_out) == ("masuk", "keluar")
        assert pid_in == pid_out


def test_jeda_dari_proses_lain_ditaati_lintas_proses(tmp_path):
    clock = FakeClock(1000.0)
    limiter, _ = limiter_for(tmp_path, clock)
    with limiter.lock("bps.example", min_interval=2.0):
        pass  # menulis last_request = 1000.0 ke berkas kunci
    ctx = multiprocessing.get_context("spawn")
    result = tmp_path / "hasil.json"
    child = ctx.Process(target=delay_worker, args=(tmp_path, "bps.example", 1000.5, 2.0, result))
    child.start()
    child.join(120)
    assert child.exitcode == 0
    assert json.loads(result.read_text(encoding="utf-8")) == [1.5]


def test_kunci_dilepas_otomatis_bila_proses_pemegang_dimatikan_paksa(tmp_path):
    ctx = multiprocessing.get_context("spawn")
    held, release = ctx.Event(), ctx.Event()
    child = ctx.Process(target=crash_worker, args=(tmp_path, "bps.example", held, release))
    child.start()
    try:
        assert held.wait(120)
        limiter = DomainLimiter(tmp_path, poll_interval=0.02)
        with pytest.raises(LockTimeout):
            with limiter.lock("bps.example", timeout=0.3):
                pytest.fail("kunci seharusnya masih dipegang proses lain")
        child.terminate()
        child.join(60)
        with limiter.lock("bps.example", timeout=30):
            pass
    finally:
        if child.is_alive():
            child.terminate()
            child.join(60)
