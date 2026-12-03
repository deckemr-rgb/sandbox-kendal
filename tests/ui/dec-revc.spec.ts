import { test, expect } from "../../web/node_modules/@playwright/test";
import { snapshotPlacement, samePortal } from "../../web/app/wilayah-data/map-revc-contract";
import { compareSite, nextSite, parseSiteGeometry } from "../../web/app/kabupaten/site-editor-model";
import { touchesSite } from "../../web/app/kabupaten/site-editor-geometry";
import { compareTravel, type RoadGraph } from "../../web/app/wilayah-data/map-revc-routing";

const ring = [[110.2,-6.90], [110.24,-6.90], [110.24,-6.86], [110.2,-6.86], [110.2,-6.90]];
const area = parseSiteGeometry({type: "Polygon", coordinates: [ring]});
const original = { id: "osm:way/1", name: "Uji", geometry: area, heightM: null };
const plan = { proposalId: "kendal-test", scenarioRef: "case-test", parentVersion: null, version: 1, horizontalCrs: "EPSG:4326" as const, patches: [] };

test("cutoff WIB admits a pre-cutoff file but demotes a later release and an unknown release", () => {
  expect(snapshotPlacement({ releasedAt: null, availableBy: "2026-11-30T16:59:59Z" })).toBe("baseline");
  expect(snapshotPlacement({ releasedAt: "2026-11-30T17:00:00Z", availableBy: "2026-11-29T12:00:00Z" })).toBe("context");
  expect(snapshotPlacement({ releasedAt: null, availableBy: null })).toBe("context");
});

test("source identity and normalized nearby names support POI reconciliation", () => {
  expect(samePortal({name: " CAFE Éka ", layer: "shop", point: [110.2,-6.9]},
    {name: "Cafe Eka", layer: "shop", point: [110.20003,-6.9]})).toBe(true);
  expect(samePortal({name: "", layer: "shop", point: [110.2,-6.9]},
    {name: "", layer: "shop", point: [110.2,-6.9]})).toBe(false);
});

test("invalid import rejects bow ties, unclosed polygons and a foreign CRS", () => {
  expect(() => parseSiteGeometry({ type: "Polygon", coordinates: [[ring[0],ring[2],ring[1],ring[3],ring[0]]] })).toThrow();
  expect(() => parseSiteGeometry({ type: "Polygon", coordinates: [ring.slice(0,4)] })).toThrow();
  expect(() => parseSiteGeometry({ type: "Polygon", crs: {name: "EPSG:32749"}, coordinates: [ring] })).toThrow();
});

test("phase patches preserve the baseline and distinguish moving and removing", () => {
  const moved = parseSiteGeometry({type: "Polygon", coordinates: [ring.map(([x,y]) => [x+.01,y])]});
  const change = { featureId: original.id, baseFeatureId: original.id, operation: "change" as const,
    name: "Uji", phaseId: 2 as const, startYear: 2031, endYear: null, geometry: moved, heightM: 9,
    elevationM: null, verticalDatum: "LWS" as const, sourceIds: [], uncertainty: "Konseptual" };
  expect(() => nextSite(plan, {...change, elevationM: -12})).toThrow();
  const version = nextSite(plan, change);
  expect(version.parentVersion).toBe(1);
  expect(compareSite([original], version.patches, 2030, 2).after[0].status).toBe("retained");
  expect(compareSite([original], version.patches, 2031, 1).after[0].status).toBe("retained");
  const active = compareSite([original], version.patches, 2031, 2);
  expect(active.before[0].geometry).toEqual(area);
  expect(active.after[0].status).toBe("moved");
  expect(active.removed[0].geometry).toEqual(area);
  const removed = nextSite(version, {...change, operation: "remove", geometry: null, heightM: null, startYear: 2032, phaseId: 3});
  expect(compareSite([original], removed.patches, 2032, 3).after).toEqual([]);
  expect(compareSite([original], removed.patches, 2032, 3).removed[0].status).toBe("removed");
});

test("source status, inventory and filtering come from the frozen local inputs", async ({request}) => {
  const snapshot = await (await request.get("/wilayah-data/snapshot")).json();
  expect(snapshot.admin.counts).toEqual({kecamatan: 20, desa: 286});
  expect(snapshot.layers.find((item: {id: string}) => item.id === "hazard").status).toBe("missing");
  const osm = snapshot.sources.find((item: {id: string}) => item.id === "osm-java-20261129");
  expect(osm.placement).toBe("baseline");
  expect(osm.availableBy).toBe("2026-11-29T23:56:54Z");
  const bbox = "109.913,-7.215,110.377,-6.719";
  const search = await request.get("/wilayah-data/fitur", {params: {bbox, layers: "road", q: "walisongo", limit: 20}});
  expect(search.ok()).toBe(true);
  const data = await search.json();
  expect(data.features.length).toBeGreaterThan(0);
  expect(data.features.every((item: {id: string}) => item.id.startsWith("osm:way/"))).toBe(true);
  expect(new Set(data.features.map((item: {id: string}) => item.id)).size).toBe(data.features.length);
  expect(data.features.some((item: {properties: {adminIds: string[]}}) => item.properties.adminIds.length > 1)).toBe(true);
  const empty = await (await request.get("/wilayah-data/fitur", {params: {bbox, layers: "school", q: "no-matches-revc-test"}})).json();
  expect(empty.features).toEqual([]);
  expect(empty.status).toBe("available");
  expect((await request.get("/wilayah-data/fitur?bbox=0,0,190,90&layers=road")).status()).toBe(400);
});

test("local GLB catalog has both building LODs and remains allowlisted", async ({request}) => {
  const response = await request.get("/wilayah-data/atlas/bangunan.json");
  expect(response.ok()).toBe(true);
  const groups = await response.json();
  const parent = groups.tiles.find((g: {children: unknown[]}) => g.children.length > 0);
  expect(parent.lod).toBe(14);
  expect(parent.children[0].lod).toBe(16);
  const glb = await request.get(parent.children[0].url, {headers: {Range: "bytes=0-11"}});
  expect(glb.status()).toBe(206);
  expect((await glb.body()).subarray(0, 4).toString()).toBe("glTF");
  expect((await request.get("/wilayah-data/atlas/gabungan/bangunan/16/0-0.glb")).status()).toBe(404);
  expect((await request.get("/wilayah-data/atlas/gabungan/bangunan/%252e%252e%252fmanifest.json")).status()).toBe(404);
});

test("routing respects directions and reports zero on identical comparisons", () => {
  const roads: RoadGraph = {
    "osm:way/101": ["primary", "forward", 40, [[[1,110.2,-6.9], [2,110.21,-6.9]]]],
    "osm:way/102": ["secondary", "both", 20, [[[1,110.2,-6.9], [3,110.205,-6.902], [2,110.21,-6.9]]]],
  };
  const start: [number, number] = [110.20,-6.90], end: [number, number] = [110.21,-6.90];
  expect(compareTravel(roads, start, end, []).deltaMinutes).toBe(0);
  const closed = compareTravel(roads, start, end, ["osm:way/101", "osm:way/999"]);
  expect(closed.deltaMinutes).toBeGreaterThan(0);
  expect(closed.effectiveClosures).toEqual(["osm:way/101"]);
  expect(closed.unrecognizedClosures).toEqual(["osm:way/999"]);
  expect(compareTravel(roads, end, start, ["osm:way/102"]).after.status).toBe("missing");
});

test("exact site intersection preserves holes and selects a crossing line", () => {
  const hole = [[110.21,-6.89],[110.21,-6.88],[110.22,-6.88],[110.22,-6.89],[110.21,-6.89]];
  const polygon = parseSiteGeometry({type: "Polygon", coordinates: [ring, hole]});
  expect(touchesSite({type: "Point", coordinates: [110.215,-6.885]}, polygon)).toBe(false);
  expect(touchesSite({type: "LineString", coordinates: [[110.18,-6.885],[110.25,-6.885]]}, polygon)).toBe(true);
});

test("county entrypoint draws terrain and switches compressed Atlas building LODs", async ({page}, testInfo) => {
  await page.goto("/wilayah-data/dec-revc-test");
  const county = page.getByRole("region", {name: "Geografi Kabupaten Kendal"});
  const map = county.getByRole("region", {name: "Peta kondisi Kabupaten Kendal"});
  await expect(map).toHaveAttribute("data-map-mode", "3d", {timeout: 45000});
  await page.getByRole("button", {name: "Uji LOD 14"}).click();
  await expect(map).toHaveAttribute("data-atlas-building-lods", /14/, {timeout: 45000});
  await page.getByRole("button", {name: "Uji LOD 16"}).click();
  await expect(map).toHaveAttribute("data-atlas-building-lods", /16/, {timeout: 45000});
  await expect(map).not.toHaveAttribute("data-atlas-building-lods", /14/);
  await expect(map).toHaveAttribute("data-atlas-landmarks", /masjid-agung\.glb/, {timeout: 30000});
  await expect(map).toHaveAttribute("data-atlas-vegetation", /[1-9]\d*/, {timeout: 30000});
  await expect(page.getByLabel("Viewport uji")).toContainText("15.3");
  await map.screenshot({path: testInfo.outputPath("county-lod-16.png")});
  await county.getByText("Lapisan dan sumber data", {exact: true}).click();
  const imagery = page.waitForResponse(response => response.url().endsWith("/permukaan/permukaan.pmtiles") && response.status() === 206);
  await county.getByRole("checkbox", {name: "Citra Atlas · Juli 2024–Agustus 2025"}).check();
  expect((await imagery).headers()["content-range"]).toMatch(/^bytes /);
  await county.getByRole("button", {name: "Tampilkan 2D"}).click();
  await expect(map).toHaveAttribute("data-map-mode", "2d");
  await expect(map).not.toHaveAttribute("data-atlas-building-lods");
  const response = await page.evaluate(async () => {
    const aborter = new AbortController();
    const file = "/wilayah-data/medan.pmtiles";
    const large = await fetch(file, {headers: {Range: "bytes=0-4194303"}, signal: aborter.signal});
    await large.body?.getReader().read();
    aborter.abort();
    return (await fetch(file, {headers: {Range: "bytes=-127"}})).status;
  });
  expect(response).toBe(206);
});

test("keyboard can inspect indexed locations and objects without WebGL", async ({page}) => {
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind: string, ...args: unknown[]) {
      return kind.startsWith("webgl") ? null : Reflect.apply(get, this, [kind, ...args]);
    } as typeof get;
  });
  await page.goto("/wilayah-data/dec-revc-test");
  const county = page.getByRole("region", {name: "Geografi Kabupaten Kendal"});
  await expect(county.getByText(/WebGL tidak tersedia/)).toBeVisible();
  await county.getByRole("searchbox").fill("Sukorejo");
  await county.getByRole("list", {name: "Hasil pencarian wilayah"}).getByRole("button", {name: "Sukorejo · 33.24.03", exact: true}).press("Enter");
  await expect(county.getByLabel("Desa atau kelurahan")).toContainText("33.24.03.2017");
  await county.getByRole("searchbox").fill("Walisongo");
  await county.getByRole("list", {name: "Daftar objek"}).getByRole("button", {name: /Walisongo/}).first().press("Enter");
  await expect(county.getByRole("region", {name: "Detail objek"})).toContainText("osm:way/");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("editor saves, reopens, and synchronizes the selected year and phase", async ({page}) => {
  await page.route("**/wilayah-data/medan.pmtiles", route => route.fulfill({status: 503}));
  await page.goto("/wilayah-data/dec-revc-test?editor=1");
  const editor = page.getByRole("region", {name: "Editor tapak"});
  await expect(editor.getByText(/Aset Atlas tidak tersedia/)).toBeVisible();
  await editor.getByLabel("GeoJSON tapak").fill(JSON.stringify(area));
  await editor.getByRole("button", {name: "Impor GeoJSON"}).press("Enter");
  await editor.getByRole("button", {name: "Periksa objek beririsan"}).press("Enter");
  await expect(editor.getByRole("region", {name: "Objek beririsan"})).toContainText(/[1-9]\d* objek beririsan/, {timeout: 25000});
  await editor.getByLabel("Nama objek").fill("Usulan uji REV-C");
  await editor.getByRole("combobox", {name: "Fase", exact: true}).selectOption("2");
  await editor.getByLabel("Tahun", {exact: true}).fill("2031");
  await editor.getByRole("button", {name: "Simpan versi perubahan"}).press("Enter");
  await expect(editor.getByRole("region", {name: "Status objek menurut fase"})).toContainText("Usulan uji REV-C");
  await editor.getByRole("button", {name: "Sebelum", exact: true}).press("Enter");
  await expect(editor.getByRole("region", {name: "Status objek menurut fase"})).not.toContainText("Usulan uji REV-C");
  await expect(editor.getByLabel("Tahun", {exact: true})).toHaveValue("2031");
  await editor.getByRole("button", {name: "Sesudah", exact: true}).press("Enter");
  await editor.getByRole("combobox", {name: "Fase", exact: true}).selectOption("1");
  await expect(editor.getByRole("region", {name: "Status objek menurut fase"})).not.toContainText("Usulan uji REV-C");
  await page.reload();
  await editor.getByRole("button", {name: "Buka versi tersimpan"}).press("Enter");
  await expect(editor.getByText("Versi 2 dibuka.")).toBeVisible();
  await editor.getByLabel("Tahun", {exact: true}).fill("2031");
  await editor.getByRole("combobox", {name: "Fase", exact: true}).selectOption("2");
  await expect(editor.getByRole("region", {name: "Status objek menurut fase"})).toContainText("Usulan uji REV-C");
});

test("real road network produces a connected route and evaluates a closure", async ({request}) => {
  const streets = await request.get("/wilayah-data/fitur", {params: {layers:"road", q:"walisongo", limit:"20"}});
  expect(streets.ok()).toBe(true);
  const features = (await streets.json()).features;
  const way = features.find((item: {geometry: {type: string; coordinates: unknown[]}}) =>
    item.geometry.type === "LineString" && item.geometry.coordinates.length > 1);
  expect(way).toBeDefined();
  const coordinates = way.geometry.coordinates;
  const input = {origin: coordinates[0], destination: coordinates.at(-1), closedWays: []};
  const call = async (data: typeof input) => {
    const response = await request.post("/wilayah-data/akses", {data});
    expect(response.ok()).toBe(true);
    return response.json();
  };
  let baseline = await call(input);
  if (baseline.before.status !== "available") {
    [input.origin, input.destination] = [input.destination, input.origin];
    baseline = await call(input);
  }
  expect(baseline.before.status).toBe("available");
  expect(baseline.before.distanceM).toBeGreaterThan(0);
  expect(baseline.deltaMinutes).toBe(0);
  const changed = await call({...input, closedWays: baseline.before.wayIds.slice(0, 1)});
  expect(changed.effectiveClosures).toHaveLength(1);
  expect(changed.after.status === "missing" || changed.deltaMinutes >= 0).toBe(true);
});

test("unavailable Atlas and absent index retain the local navigation map", async ({page, request}) => {
  test.skip(process.env.REVC_MISSING_TEST !== "1", "Uses the isolated preview with no Atlas or imported index.");
  expect((await request.head("/wilayah-data/medan.pmtiles")).status()).toBe(503);
  expect((await request.get("/wilayah-data/fitur")).status()).toBe(503);
  expect((await (await request.get("/wilayah-data/snapshot")).json()).status).toBe("partial");
  await page.goto("/wilayah-data/dec-revc-test");
  const county = page.getByRole("region", {name: "Geografi Kabupaten Kendal"});
  await expect(county.getByText(/Aset Atlas tidak tersedia/)).toBeVisible();
  await expect(county.getByRole("img", {name: "Batas wilayah Kendal dua dimensi"}).locator("path[data-region-id]")).toHaveCount(20);
  await expect(county.getByLabel("Kecamatan")).toContainText("Sukorejo");
});
