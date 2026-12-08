from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest

from kendal.contract import canonical_json
from service import portfolio_api as store
from service.store import ApiError


@pytest.fixture
def archive(tmp_path, monkeypatch):
    store.initialize(tmp_path)
    with store.database(tmp_path, write=True) as db:
        db.execute("INSERT INTO snapshots VALUES(?,?)", ("test", canonical_json({"snapshot_id": "test"})))
    def calculate(snapshot, submission):
        amount = str(sum(p["amount"] for p in submission["projects"]))
        return {"method_version": "fixture", "annual": [{"year": 2026, "delta": amount}]}
    monkeypatch.setattr(store, "simulate", calculate)
    return tmp_path


def body(amount, parent=None):
    return {"snapshot_id": "test", "projects": [{"id": "A", "amount": amount}], "facilities": [], "parent_id": parent}


def test_simultaneous_writers_retry_and_restart(archive):
    original = store.revision(archive, body(2))
    ready = Barrier(2)

    def writer(amount):
        ready.wait(timeout=10)
        try:
            return store.revision(archive, body(amount, original["id"]))
        except ApiError as error:
            return error.status
    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes = list(pool.map(writer, [3, 5]))
    assert outcomes.count(409) == 1
    winner = next(v for v in outcomes if v != 409)
    assert store.revision(archive, body(2)) == original
    store.initialize(archive)
    saved = store.state(archive)
    assert saved["head"] == winner and len(saved["versions"]) == 2
    assert int(winner["marginal_delta"]) == winner["projects"][0]["amount"] - 2


def test_preview_rebase_and_collection_recovery(archive):
    assert store.revision(archive, body(2), preview=True)["marginal_delta"] == "2"
    assert not store.state(archive)["versions"]
    version = store.revision(archive, body(2))
    updated = body(5, version["id"]) | {"baseline_policy": "constant_real"}
    assert store.revision(archive, updated)["marginal_delta"] is None
    job, new = store.start_job(archive)
    assert new and store.start_job(archive)[0]["id"] == job["id"]
    store.initialize(archive)
    assert store.state(archive)["collection"]["status"] == "failed"
    assert store.start_job(archive)[1]


def test_invalid_input_and_archive_integrity(archive):
    with pytest.raises(ApiError) as bad:
        store.revision(archive, {"projects": []})
    assert bad.value.status == 422
    archived = store.revision(archive, body(3))
    with store.database(archive, write=True) as db:
        db.execute("UPDATE revisions SET payload='{}' WHERE id=?", (archived["id"],))
    with pytest.raises(ApiError) as corrupted:
        store.state(archive)
    assert corrupted.value.body["code"] == "portfolio_integrity"
