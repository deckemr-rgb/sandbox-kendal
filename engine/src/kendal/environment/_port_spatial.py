"""Consume pinned REV-C evidence and produce geometry-free screening results."""

from functools import lru_cache
from decimal import Decimal
from math import isfinite

from ._port_inventory import HASH, PHASES, Measure, identifier, ids, number, obj

UTM = "EPSG:32749"
WGS84 = "EPSG:4326"
LAYERS = {"flood": "flood_exposure", "coastal": "coastal_exposure",
          "habitat": "habitat_overlap", "land-cover": "land_cover_overlap"}
MAX_VERTICES = 20000


def _components(geometry, polygons):
    if geometry.get("type") == "Polygon":
        polygons = [polygons]
    elif geometry.get("type") != "MultiPolygon":
        raise ValueError("GEOMETRY_INVALID")
    if not isinstance(polygons, list) or not polygons:
        raise ValueError("GEOMETRY_INVALID")
    return polygons


def _polygon(raw, crs):
    if crs not in (WGS84, UTM):
        raise ValueError("HORIZONTAL_CRS_UNSUPPORTED")
    geometry = obj(raw)
    if "crs" in geometry:
        raise ValueError("GEOMETRY_EMBEDDED_CRS_UNSUPPORTED")
    polygons = _components(geometry, geometry.get("coordinates"))
    count = 0
    for polygon in polygons:
        if not isinstance(polygon, list) or not polygon:
            raise ValueError("GEOMETRY_INVALID")
        for ring in polygon:
            if not isinstance(ring, list) or len(ring) < 4 or ring[0] != ring[-1]:
                raise ValueError("GEOMETRY_INVALID")
            count += len(ring)
            if count > MAX_VERTICES:
                raise ValueError("GEOMETRY_VERTEX_LIMIT")
            for point in ring:
                if (not isinstance(point, (tuple, list)) or len(point) != 2
                        or any(type(x) not in (int, float) or not -10000000 <= x <= 10000000 for x in point)):
                    raise ValueError("GEOMETRY_INVALID")
                x, y = point
                # UTM 49 south limits are sufficient to reject geographic coordinates mislabeled as metres.
                valid = (108 <= x <= 114 and -80 <= y <= 0 if crs == WGS84
                         else 166000 <= x <= 835000 and 1100000 <= y <= 10000000)
                if not valid:
                    raise ValueError("GEOMETRY_OUTSIDE_CRS_DOMAIN")
    try:
        from pyproj import Transformer
        from shapely import GEOSException
        from shapely.geometry import shape
        from shapely.ops import transform
    except ImportError:
        raise ValueError("GEOMETRY_BACKEND_UNAVAILABLE") from None
    try:
        polygon = shape(geometry)
        if not polygon.is_valid or polygon.is_empty:
            raise ValueError("GEOMETRY_INVALID")
        if crs == WGS84:
            polygon = transform(_utm_transformer(Transformer).transform, polygon)
        if not polygon.is_valid or not isfinite(polygon.area) or polygon.area <= 0:
            raise ValueError("GEOMETRY_INVALID")
    except (GEOSException, OverflowError, TypeError):
        raise ValueError("GEOMETRY_INVALID") from None
    return polygon


@lru_cache(maxsize=1)
def _utm_transformer(transformer):
    return transformer.from_crs(WGS84, UTM, always_xy=True)


def _geometry(entry):
    datum = entry.get("verticalDatum", entry.get("vertical_datum"))
    elevation = entry.get("elevationM", entry.get("elevation_m"))
    if elevation is not None:
        if datum not in ("WGS84-ellipsoid", "terrain-relative"):
            raise ValueError("VERTICAL_DATUM_INCOMPATIBLE")
        if type(elevation) not in (int, float) or not -12000 <= elevation <= 10000:
            raise ValueError("GEOMETRY_ELEVATION_INVALID")
    return _polygon(entry.get("geometry"), entry.get("horizontal_crs", WGS84))


def _phase(value):
    if type(value) is int and 1 <= value <= 3:
        return f"PH{value}"
    return value if value in PHASES else None


def _patches(proposal, schedule):
    patches = []
    for raw in proposal.get("patches") or ():
        entry = obj(raw)
        ref = identifier(entry.get("featureId", entry.get("feature_id")))
        phase = _phase(entry.get("phaseId", entry.get("phase_id")))
        start = entry.get("startYear", entry.get("start_year"))
        end = entry.get("endYear", entry.get("end_year"))
        op = entry.get("operation")
        if (not ref or phase is None or type(start) is not int or not 1900 <= start <= 2200
                or end is not None and (type(end) is not int or not start <= end <= 2200)
                or op not in ("add", "change", "remove")):
            raise ValueError("PATCH_METADATA_INVALID")
        base = entry.get("baseFeatureId", entry.get("base_feature_id"))
        if (op == "add" and base is not None or op != "add" and base != ref
                or op == "remove" and entry.get("geometry") is not None):
            raise ValueError("PATCH_IDENTITY_INVALID")
        if phase not in schedule:
            continue
        start = max(start, schedule[phase][0])
        if end is not None and end < start:
            continue
        patches.append((ref, start, end, op, entry))
    return patches


def _area(polygon):
    return (Decimal(str(polygon.area)) / 10000).quantize(Decimal("0.000001"))


class Spatial:
    def __init__(self, context, config, schedule, proposal):
        self.context = context
        self.input = obj(config.get("spatial"))
        self.snapshot = obj(self.input.get("snapshot"))
        self.snapshot_id = identifier(self.snapshot.get("id"))
        manifest = self.snapshot.get("manifestSha256")
        self.manifest = (manifest if isinstance(manifest, str) and HASH.fullmatch(manifest) else None)
        self.blocked = {row["source_id"] for row in context.snapshot.get("source_records", ())
                        if row.get("access") in {"restricted", "prohibited"}}
        self.reason = None
        if not self.snapshot:
            self.reason = "REVC_SNAPSHOT_UNAVAILABLE"
        elif (not self.snapshot_id or not self.manifest
              or self.manifest != context.snapshot.get("revc_manifest_hash")
              or self.snapshot.get("geographyVersion") != context.snapshot.get("geography_version")
              or (context.snapshot.get("revc_snapshot_id") is not None
                  and self.snapshot_id != context.snapshot["revc_snapshot_id"])):
            self.reason = "REVC_SNAPSHOT_PIN_MISMATCH"
        self.patches = []
        self.patch_reason = None
        try:
            self.patches = _patches(proposal, schedule)
        except ValueError as error:
            self.patch_reason = str(error)
        self._scenes = {}
        self._layers = {}

    def _sources(self, evidence):
        sources = set(ids(evidence.get("source_ids")))
        return tuple(sorted(sources)) if sources and not sources & self.blocked else ()

    def _evidence(self, evidence):
        return (self._sources(evidence) and evidence.get("snapshot_id") == self.snapshot_id
                and evidence.get("access") in {"public", "local_only", "synthetic"}
                and evidence.get("placement", "baseline") == "baseline"
                and identifier(evidence.get("period")))

    def _scene(self, year):
        active = [(ref, op, raw) for ref, start, end, op, raw in self.patches
                  if start <= year and (end is None or year <= end)]
        if not active:
            raise ValueError("SITE_FOOTPRINT_UNAVAILABLE")
        key = tuple(id(raw) for _, _, raw in active)
        if key in self._scenes:
            return self._scenes[key]
        existing = self.input.get("baseline_features")
        baseline = {}
        refs = {ref for ref, op, raw in active}
        sources = set()
        for row in existing or ():
            feature = obj(row)
            ref = identifier(feature.get("id"))
            if ref in refs:
                if ref in baseline:
                    raise ValueError("PATCH_BASELINE_FEATURE_DUPLICATE")
                if not self._evidence(feature):
                    raise ValueError("PATCH_BASELINE_FEATURE_EVIDENCE_MISSING")
                baseline[ref] = _geometry(feature)
                sources.update(self._sources(feature))
        after = baseline.copy()
        for ref, op, raw in active:
            patch_sources = set(ids(raw.get("sourceIds", raw.get("source_ids"))))
            if patch_sources & self.blocked:
                raise ValueError("PATCH_SOURCE_RESTRICTED")
            sources.update(patch_sources)
            if op == "add":
                if ref in after:
                    raise ValueError("PATCH_IDENTITY_CONFLICT")
            elif ref not in after:
                raise ValueError("PATCH_BASELINE_FEATURE_MISSING")
            if op == "remove":
                del after[ref]
            else:
                after[ref] = _geometry(raw)
        from shapely.ops import unary_union

        scene = unary_union(list(baseline.values())), unary_union(list(after.values())), tuple(sorted(sources))
        self._scenes[key] = scene
        return scene

    def _layer(self, name):
        if name in self._layers:
            return self._layers[name]
        evidence = obj(obj(self.input.get("layers")).get(name))
        if not evidence:
            raise ValueError("SCREENING_LAYER_UNAVAILABLE")
        if (not self._evidence(evidence) or not number(evidence.get("resolution_m"))
                or evidence.get("coverage_complete") is not True):
            raise ValueError("SCREENING_LAYER_COVERAGE_UNVERIFIED")
        features = evidence.get("features")
        if not isinstance(features, list) or len(features) > 10000:
            raise ValueError("SCREENING_FEATURE_SET_INVALID")
        polygons = []
        for feature in features:
            properties = obj(obj(feature).get("properties"))
            if properties.get("rights") in {"restricted", "prohibited"}:
                raise ValueError("SCREENING_FEATURE_RESTRICTED")
            polygons.append(_polygon(obj(feature).get("geometry"), evidence.get("horizontal_crs")))
        try:
            from shapely.ops import unary_union
        except ImportError:
            raise ValueError("GEOMETRY_BACKEND_UNAVAILABLE") from None
        layer = unary_union(polygons), evidence
        self._layers[name] = layer
        return layer

    def overlay(self, year, name):
        try:
            if self.reason or self.patch_reason:
                raise ValueError(self.reason or self.patch_reason)
            before, after, patch_sources = self._scene(year)
            polygons, evidence = self._layer(name)
            sources = tuple(sorted(set(self._sources(evidence) + patch_sources)))
            # Horizontal intersection reports geometric screening of the changed feature set.
            original = Measure(_area(before.intersection(polygons)), (), sources, (), "illustrative")
            scenario = Measure(_area(after.intersection(polygons)), (), sources, (), "illustrative")
            footprint = Measure(_area(after), (), patch_sources, (), "illustrative")
            hazard = Measure(_area(before.union(after).intersection(polygons)), (), sources, (), "illustrative")
            return original, scenario, footprint, hazard, {
                "layer_id": name, "period": evidence["period"],
                "resolution_m": str(number(evidence["resolution_m"])), "horizontal_crs": UTM,
                "access": evidence["access"],
            }
        except ValueError as error:
            missing = Measure(reasons=(str(error),))
            return missing, missing, missing, missing, {"layer_id": name}

    def access(self, year):
        evidence = obj(self.input.get("access"))
        reasons = []
        if self.reason:
            reasons.append(self.reason)
        elif evidence.get("year") != year or not self._evidence(evidence):
            reasons.append("PINNED_ACCESS_COMPARISON_MISSING")
        elif (evidence.get("scenario_ref") != self.context.scenario["scenario_version_id"]
              or evidence.get("baseline_ref") != self.context.baseline["scenario_version_id"]
              or evidence.get("mode") != "car" or not identifier(evidence.get("origin_id"))
              or not identifier(evidence.get("destination_id"))):
            reasons.append("ACCESS_SCOPE_MISMATCH")
        comparison = obj(evidence.get("comparison"))
        if not reasons and (comparison.get("method") != "osm-dijkstra-car-v1"
                            or comparison.get("unrecognizedClosures")):
            reasons.append("ACCESS_METHOD_OR_CLOSURES_UNVERIFIED")
        result = {}
        sources = self._sources(evidence) if not reasons else ()
        for metric_id, unit, field in (("access_time", "min", "minutes"),
                                       ("access_distance", "m", "distanceM")):
            sides = []
            for world in ("before", "after"):
                payload = obj(comparison.get(world))
                amount = number(payload.get(field)) if not reasons and payload.get("status") == "available" else None
                codes = reasons or (["NETWORK_ROUTE_UNAVAILABLE"] if amount is None else ["FREE_FLOW_CAR_SCREEN"])
                sides.append(Measure(amount, tuple(codes), sources, (),
                                     "illustrative" if amount is not None else "missing_input"))
            before, after = sides
            result[metric_id] = (unit, before, after)
        return result
