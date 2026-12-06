"""Pinned public references and geographic context for the Pelabuhan Kendal PH1 proxy."""

from functools import lru_cache

from kendal.contract import CONTRACTS, canonical_hash, read_json

PORT_CALIBRATION_ID = "pelabuhan-kendal-ph1-v1"


@lru_cache(maxsize=1)
def port_calibration():
    profile = read_json(CONTRACTS / "kendal" / "port-calibration-v1.json")
    return profile | {"profile_hash": canonical_hash(profile)}
