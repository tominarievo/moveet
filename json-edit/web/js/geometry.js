// Pure coordinate/geometry helpers shared by the editor map.

export function coordNum(value) {
  return Number(Number(value).toFixed(7));
}
export function haversineKmJs(lat1, lon1, lat2, lon2) {
  const R = 6371.0088;
  const toRad = Math.PI / 180;
  const p1 = lat1 * toRad,
    p2 = lat2 * toRad;
  const dp = (lat2 - lat1) * toRad;
  const dl = (lon2 - lon1) * toRad;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
export function circlePoint(lat, lon, radiusKm, bearing) {
  const dLat = (radiusKm / 111.32) * Math.cos(bearing);
  const dLon =
    (radiusKm / (111.32 * Math.max(0.1, Math.cos((lat * Math.PI) / 180)))) * Math.sin(bearing);
  return [lon + dLon, lat + dLat];
}

export function stripRing(ring) {
  if (!Array.isArray(ring)) return [];
  const pts = ring
    .filter((p) => Array.isArray(p) && p.length >= 2)
    .map((p) => [Number(p[0]), Number(p[1])])
    .filter(([lon, lat]) => Number.isFinite(lon) && Number.isFinite(lat));
  if (pts.length > 1) {
    const a = pts[0],
      b = pts[pts.length - 1];
    if (Math.abs(a[0] - b[0]) < 1e-12 && Math.abs(a[1] - b[1]) < 1e-12) pts.pop();
  }
  return pts;
}
export function collectPolygons(obj, out) {
  if (!obj || typeof obj !== "object") return;
  if (obj.type === "Feature") {
    collectPolygons(obj.geometry, out);
    return;
  }
  if (obj.type === "FeatureCollection") {
    (obj.features || []).forEach((feature) => collectPolygons(feature, out));
    return;
  }
  if (obj.type === "Polygon" && Array.isArray(obj.coordinates)) {
    const rings = obj.coordinates.map(stripRing).filter((r) => r.length >= 3);
    if (rings.length) out.push(rings);
    return;
  }
  if (obj.type === "MultiPolygon" && Array.isArray(obj.coordinates)) {
    obj.coordinates.forEach((polygon) => {
      const rings = (polygon || []).map(stripRing).filter((r) => r.length >= 3);
      if (rings.length) out.push(rings);
    });
    return;
  }
  throw new Error("Polygon / MultiPolygon / Feature / FeatureCollection を指定してください");
}
export function polygonsFromGeoJson(obj) {
  const out = [];
  collectPolygons(obj, out);
  return out;
}
export function polygonsToGeoJson(polygons) {
  const closed = polygons
    .filter((poly) => poly.length && poly[0].length >= 3)
    .map((poly) =>
      poly.map((ring) => {
        const pts = ring.map((p) => [p[0], p[1]]);
        if (pts.length) pts.push([pts[0][0], pts[0][1]]);
        return pts;
      })
    );
  if (closed.length === 0) return null;
  return closed.length === 1
    ? { type: "Polygon", coordinates: closed[0] }
    : { type: "MultiPolygon", coordinates: closed };
}

export function pointInRingLonLat(lon, lat, ring) {
  let inside = false;
  if (!ring.length) return false;
  let j = ring.length - 1;
  for (let i = 0; i < ring.length; i++) {
    const xi = ring[i][0],
      yi = ring[i][1];
    const xj = ring[j][0],
      yj = ring[j][1];
    if (yi > lat !== yj > lat) {
      const cross = ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
      if (lon < cross) inside = !inside;
    }
    j = i;
  }
  return inside;
}
export function pointInPolygonLonLat(lon, lat, polygons) {
  if (!polygons.length || !pointInRingLonLat(lon, lat, polygons[0])) return false;
  for (let i = 1; i < polygons.length; i++) {
    if (pointInRingLonLat(lon, lat, polygons[i])) return false;
  }
  return true;
}

export function rebasePresetPathForActive(relPath) {
  if (relPath.startsWith("/") || /^[A-Za-z]:[\\/]/.test(relPath)) return relPath;
  const parts = ["configs"];
  for (const segment of relPath.replace(/\\/g, "/").split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") parts.pop();
    else parts.push(segment);
  }
  return parts.join("/");
}
