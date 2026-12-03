import { metres, type LonLat } from "./map-revc-contract";

type GraphPoint = [number, number, number];
type RoadWay = [string, "forward" | "reverse" | "both", number | null, GraphPoint[][]];
export type RoadGraph = Record<string, RoadWay>;
type Edge = { next: number; metres: number; seconds: number; way: string };
type Node = { point: LonLat; edges: Edge[] };
type QueueItem = {id: number; score: number};
type Route = {
  status: "available"; distanceM: number; minutes: number; startSnapM: number; endSnapM: number;
  coordinates: LonLat[]; wayIds: string[];
} | {status: "missing"; reason: string};
const speeds: Record<string, number> = {motorway: 70, trunk: 50, primary: 40, secondary: 35, tertiary: 30, residential: 20, service: 15};

function graph(input: RoadGraph) {
  const nodes = new Map<number, Node>();
  const ensure = ([id, x, y]: GraphPoint) => {
    const node = nodes.get(id) ?? {point: [x, y] as LonLat, edges: []};
    if (!nodes.has(id)) nodes.set(id, node);
    return node;
  };
  for (const [way, [kind, direction, speed, lines]] of Object.entries(input)) for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const a = ensure(line[i - 1]), b = ensure(line[i]);
      const length = metres(a.point, b.point);
      const seconds = length * 3.6 / (speed ?? speeds[kind.replace(/_link$/, "")] ?? 20);
      if (direction !== "reverse") a.edges.push({next: line[i][0], metres: length, seconds, way});
      if (direction !== "forward") b.edges.push({next: line[i - 1][0], metres: length, seconds, way});
    }
  }
  return nodes;
}

class MinQueue {
  private data: QueueItem[] = [];
  push(item: QueueItem) {
    let index = this.data.length;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (this.data[parent].score <= item.score) break;
      this.data[index] = this.data[parent];
      index = parent;
    }
    this.data[index] = item;
  }
  pop() {
    const first = this.data[0];
    const last = this.data.pop();
    if (!last || !this.data.length) return first;
    let index = 0;
    while (index * 2 + 1 < this.data.length) {
      const left = index * 2 + 1, right = left + 1;
      const child = right < this.data.length && this.data[right].score < this.data[left].score ? right : left;
      if (this.data[child].score >= last.score) break;
      this.data[index] = this.data[child];
      index = child;
    }
    this.data[index] = last;
    return first;
  }
}

const graphs = new WeakMap<RoadGraph, Map<number, Node>>();

export function compareTravel(input: RoadGraph, origin: LonLat, destination: LonLat, closedWays: string[]) {
  let nodes = graphs.get(input);
  if (!nodes) {
    nodes = graph(input);
    graphs.set(input, nodes);
  }
  const snap = (point: LonLat) => {
    let id = 0, best = 300;
    for (const [key, node] of nodes) {
      if (Math.abs(node.point[0] - point[0]) > .003 || Math.abs(node.point[1] - point[1]) > .003) continue;
      const distance = metres(point, node.point);
      if (distance < best) { id = key; best = distance; }
    }
    return {id, distance: best};
  };
  const start = snap(origin), end = snap(destination);
  function route(closed: Set<string>): Route {
    if (!start.id || !end.id) return {status: "missing", reason: "Titik berada lebih dari 300 m dari simpul jaringan."};
    const queue = new MinQueue();
    const scores = new Map([[start.id, 0]]);
    const previous = new Map<number, {id: number; edge: Edge}>();
    queue.push({id: start.id, score: 0});
    for (let current = queue.pop(); current; current = queue.pop()) {
      if (current.id === end.id) break;
      if (current.score !== scores.get(current.id)) continue;
      for (const edge of nodes!.get(current.id)!.edges) {
        if (closed.has(edge.way)) continue;
        const cost = current.score + edge.seconds;
        if (cost >= (scores.get(edge.next) ?? Infinity)) continue;
        scores.set(edge.next, cost);
        previous.set(edge.next, {id: current.id, edge});
        queue.push({id: edge.next, score: cost});
      }
    }
    const seconds = scores.get(end.id);
    if (seconds === undefined) return {status: "missing", reason: "Rute terhubung tidak ditemukan di jaringan lokal."};
    const trace = [nodes!.get(end.id)!.point];
    const ways = new Set<string>();
    let distanceM = 0;
    for (let current = end.id; current !== start.id;) {
      const part = previous.get(current)!;
      ways.add(part.edge.way);
      distanceM += part.edge.metres;
      current = part.id;
      trace.push(nodes!.get(current)!.point);
    }
    return {status: "available", distanceM, minutes: seconds / 60, startSnapM: start.distance,
      endSnapM: end.distance, coordinates: trace.reverse(), wayIds: [...ways].reverse()};
  }
  const effectiveClosures = [...new Set(closedWays)].filter(way => Object.hasOwn(input, way));
  const before = route(new Set());
  const after = effectiveClosures.length ? route(new Set(effectiveClosures)) : before;
  return {method: "osm-dijkstra-car-v1", before, after, effectiveClosures,
    unrecognizedClosures: [...new Set(closedWays)].filter(way => !Object.hasOwn(input, way)),
    deltaMinutes: before.status === "available" && after.status === "available" ? after.minutes - before.minutes : null};
}
