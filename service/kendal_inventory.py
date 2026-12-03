from datetime import datetime


LAYER_IDS = {
    "road": "roads", "building": "building-footprints", "poi": "osm-inventory", "shop": "poi-retail",
    "school": "schools", "health": "health-facilities", "market": "markets", "drainage": "drainage",
    "land-cover": "land-cover", "water-network": "water-network", "hazard": "flood-coastal-hazards",
    "zoning": "zoning", "parcels": "parcels",
}


def reconcile_map_inventory(snapshot, inventory):
    """Describe the indexed GIS vintage alongside the earlier evidence inventory."""
    if not inventory:
        return
    cutoff = datetime.fromisoformat(snapshot["cutoff_at"])
    sources = {row["source_id"]: row for row in snapshot["sources"]}
    known = set()
    documented_licenses = {"osm-java-20261129": "ODbL 1.0", "overture-places-20261118": "CDLA-Permissive-2.0",
                           "esa-worldcover-2021-v200": "CC BY 4.0"}
    for source in inventory["sources"]:
        ref = source["id"]
        by = source.get("releasedAt") or source.get("availableBy")
        license_text = source.get("rights") or ""
        license_match = ref in documented_licenses and documented_licenses[ref] in license_text
        if by and license_match and datetime.fromisoformat(by.replace("Z", "+00:00")) <= cutoff:
            known.add(ref)
        sources[ref] = {
            "source_id": ref, "title": source["title"], "publisher": source["publisher"],
            "uri": source.get("url"), "version": source["version"], "sha256": source.get("sha256"),
            "observed_from": source.get("observedPeriod"), "released_at": source.get("releasedAt"),
            "available_by": source.get("availableBy"), "accessed_at": source.get("accessedAt"),
            "availability": "as_of_cutoff" if ref in known else "release_unknown",
            "license": source.get("rights"), "rights": "open" if ref in known else "local_only",
            "purpose": "baseline" if ref in known else "navigation_context",
            "resolution_or_scale": source.get("resolution"), "evidence_class": "derived",
        }
    layers = {row["layer_id"]: row for row in snapshot["layers"]}
    for row in inventory["layers"]:
        key = LAYER_IDS[row["id"]]
        refs = sorted(set(row["sourceIds"]) & known)
        if row["status"] == "available" and refs:
            layers[key] = {"layer_id": key, "title": row["title"], "status": "available",
                           "source_ids": refs, "geography_scope": "Kabupaten Kendal",
                           "coverage_count_or_status": row["count"], "coverage_unit": "fitur terpetakan",
                           "coverage_denominator": None, "mapped_villages": row["mappedVillages"],
                           "service_health": "available", "reason_codes": [], "missing_reason": None,
                           "attribution": " / ".join(sources[ref]["publisher"] for ref in refs),
                           "map_layer_id": row["id"], "mapped_not_census": True}
        elif key not in layers:
            layers[key] = {"layer_id": key, "title": row["title"], "status": "missing_input",
                           "source_ids": [], "missing_reason": row.get("reason"), "reason_codes": ["NO_VERIFIED_LAYER"]}
    for key in ("admin-districts", "admin-villages"):
        if key in layers and layers[key]["status"] == "missing_input":
            layers[key] = {**layers[key], "status": "context", "service_health": "available",
                           "missing_reason": "Batas BIG tersedia untuk navigasi. Tanggal rilis batas asli belum terverifikasi."}
    snapshot["sources"] = list(sources.values())
    snapshot["layers"] = list(layers.values())
    snapshot["layer_ids"] = sorted(key for key, row in layers.items() if row["status"] in ("available", "partial"))
    snapshot["gaps"] = [entry for entry in snapshot["gaps"] if layers.get(entry["layer_id"], {}).get("status") != "available"]
