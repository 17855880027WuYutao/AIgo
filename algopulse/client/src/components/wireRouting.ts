import type { FunctionGroup } from './canvasBoard';

type Point = { x: number; y: number };
export type FrameBounds = { id?: string; left: number; right: number; top: number; bottom: number };
type GroupBounds = FrameBounds & { members: Set<string> };

const CLEARANCE = 17;
const TURN_COST = 24;
const EPSILON = 0.01;

function inflate(bounds: FrameBounds, amount: number): FrameBounds {
  return { ...bounds, left: bounds.left - amount, right: bounds.right + amount,
    top: bounds.top - amount, bottom: bounds.bottom + amount };
}

function distance(a: Point, b: Point) {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function inside(point: Point, rect: FrameBounds) {
  return point.x > rect.left + EPSILON && point.x < rect.right - EPSILON
    && point.y > rect.top + EPSILON && point.y < rect.bottom - EPSILON;
}

// Clip a straight segment against the open interior of a clearance rectangle.
function intersects(a: Point, b: Point, rect: FrameBounds) {
  let low = 0;
  let high = 1;
  for (const [start, delta, minimum, maximum] of [
    [a.x, b.x - a.x, rect.left + EPSILON, rect.right - EPSILON],
    [a.y, b.y - a.y, rect.top + EPSILON, rect.bottom - EPSILON],
  ]) {
    if (Math.abs(delta) < EPSILON) {
      if (start <= minimum || start >= maximum) return false;
      continue;
    }
    const first = (minimum - start) / delta;
    const second = (maximum - start) / delta;
    low = Math.max(low, Math.min(first, second));
    high = Math.min(high, Math.max(first, second));
    if (high <= low) return false;
  }
  return true;
}

function borderCost(a: Point, b: Point, groups: GroupBounds[]) {
  const dx = Math.abs(a.x - b.x);
  const dy = Math.abs(a.y - b.y);
  let cost = 0;
  for (const group of groups) {
    if (dy > dx * 2.5) {
      const x = (a.x + b.x) / 2;
      if (Math.min(Math.abs(x - group.left), Math.abs(x - group.right)) < 13) {
        cost += Math.max(0, Math.min(Math.max(a.y, b.y), group.bottom) - Math.max(Math.min(a.y, b.y), group.top));
      }
    } else if (dx > dy * 2.5) {
      const y = (a.y + b.y) / 2;
      if (Math.min(Math.abs(y - group.top), Math.abs(y - group.bottom)) < 13) {
        cost += Math.max(0, Math.min(Math.max(a.x, b.x), group.right) - Math.max(Math.min(a.x, b.x), group.left));
      }
    }
  }
  return cost * 1.8;
}

interface Curve {
  start: Point;
  first: Point;
  second: Point;
  end: Point;
}
function bezier(start: Point, end: Point): Curve {
  const gap = end.x - start.x;
  const span = gap >= 0 ? Math.min(160, Math.max(0, gap / 2)) : Math.min(120, Math.max(27, Math.abs(gap) * .35));
  return { start, first: { x: start.x + span, y: start.y }, second: { x: end.x - span, y: end.y }, end };
}
function curvePath({ start, first, second, end }: Curve) {
  return `M ${start.x} ${start.y} C ${first.x} ${first.y} ${second.x} ${second.y} ${end.x} ${end.y}`;
}
function pointOnCurve(curve: Curve, t: number): Point {
  const u = 1 - t;
  const weights = [u ** 3, 3 * u ** 2 * t, 3 * u * t ** 2, t ** 3];
  const points = [curve.start, curve.first, curve.second, curve.end];
  return points.reduce((sum, point, index) => ({ x: sum.x + point.x * weights[index], y: sum.y + point.y * weights[index] }), { x: 0, y: 0 });
}
function clearCurve(curve: Curve, obstacles: FrameBounds[], groups: GroupBounds[]) {
  const left = Math.min(curve.start.x, curve.end.x);
  const right = Math.max(curve.start.x, curve.end.x);
  const top = Math.min(curve.start.y, curve.end.y);
  const bottom = Math.max(curve.start.y, curve.end.y);
  const nearby = obstacles.filter((box) => box.left <= right && box.right >= left && box.top <= bottom && box.bottom >= top);
  const steps = Math.max(24, Math.min(96, Math.ceil(distance(curve.start, curve.end) / 20)));
  let previous = curve.start;
  let nearBorder = 0;
  for (let i = 1; i <= steps; i++) {
    const next = pointOnCurve(curve, i / steps);
    if (nearby.some((rect) => intersects(previous, next, rect))) return false;
    nearBorder += borderCost(previous, next, groups);
    if (nearBorder > 50) return false;
    previous = next;
  }
  return true;
}

export function groupBounds(frames: FrameBounds[], groups: FunctionGroup[], padding = 23): GroupBounds[] {
  return groups.flatMap((group) => {
    const members = new Set(group.members);
    const boxes = frames.filter((frame) => frame.id && members.has(frame.id));
    if (boxes.length < 2) return [];
    return [{ ...inflate({ left: Math.min(...boxes.map((b) => b.left)), right: Math.max(...boxes.map((b) => b.right)),
      top: Math.min(...boxes.map((b) => b.top)), bottom: Math.max(...boxes.map((b) => b.bottom)) }, padding), members }];
  });
}

type State = { ix: number; iy: number; direction: 0 | 1; cost: number; priority: number; previous?: State };
class Queue {
  private heap: State[] = [];
  push(state: State) {
    let index = this.heap.push(state) - 1;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (this.heap[parent].priority <= state.priority) break;
      this.heap[index] = this.heap[parent];
      index = parent;
    }
    this.heap[index] = state;
  }
  pop() {
    const head = this.heap[0];
    const tail = this.heap.pop();
    if (!tail || !this.heap.length) return head;
    let index = 0;
    while (index * 2 + 1 < this.heap.length) {
      let next = index * 2 + 1;
      if (next + 1 < this.heap.length && this.heap[next + 1].priority < this.heap[next].priority) next++;
      if (tail.priority <= this.heap[next].priority) break;
      this.heap[index] = this.heap[next];
      index = next;
    }
    this.heap[index] = tail;
    return head;
  }
}

// Search an orthogonal visibility grid: card edges, endpoints, and safe lanes near group borders.
function search(start: Point, end: Point, obstacles: FrameBounds[], groups: GroupBounds[]): Point[] | undefined {
  const xs = new Set([start.x, end.x, (start.x + end.x) / 2]);
  const ys = new Set([start.y, end.y, (start.y + end.y) / 2]);
  for (const box of obstacles) {
    xs.add(box.left); xs.add(box.right);
    ys.add(box.top); ys.add(box.bottom);
  }
  for (const group of groups) {
    for (const edge of [group.left, group.right]) { xs.add(edge - CLEARANCE); xs.add(edge + CLEARANCE); }
    for (const edge of [group.top, group.bottom]) { ys.add(edge - CLEARANCE); ys.add(edge + CLEARANCE); }
  }
  const x = [...xs].sort((a, b) => a - b);
  const y = [...ys].sort((a, b) => a - b);
  const point = (ix: number, iy: number): Point => ({ x: x[ix], y: y[iy] });
  const key = (ix: number, iy: number, direction: number) => (iy * x.length + ix) * 2 + direction;
  const first: State = { ix: x.indexOf(start.x), iy: y.indexOf(start.y), direction: 0, cost: 0, priority: distance(start, end) };
  const endX = x.indexOf(end.x);
  const endY = y.indexOf(end.y);
  const queue = new Queue();
  const best = new Map<number, number>([[key(first.ix, first.iy, first.direction), 0]]);
  queue.push(first);
  let winner: State | undefined;
  let winnerCost = Infinity;
  for (let current = queue.pop(); current; current = queue.pop()) {
    if (current.priority >= winnerCost) break;
    if (current.cost !== best.get(key(current.ix, current.iy, current.direction))) continue;
    if (current.ix === endX && current.iy === endY) {
      const cost = current.cost + (current.direction ? TURN_COST : 0);
      if (cost < winnerCost) { winner = current; winnerCost = cost; }
      continue;
    }
    const from = point(current.ix, current.iy);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ix = current.ix + dx;
      const iy = current.iy + dy;
      if (ix < 0 || iy < 0 || ix >= x.length || iy >= y.length) continue;
      const to = point(ix, iy);
      if (obstacles.some((rect) => inside(to, rect) || intersects(from, to, rect))) continue;
      const direction = (dy ? 1 : 0) as 0 | 1;
      const cost = current.cost + distance(from, to) + borderCost(from, to, groups)
        + (current.direction !== direction ? TURN_COST : 0);
      const id = key(ix, iy, direction);
      if (cost >= (best.get(id) ?? Infinity)) continue;
      best.set(id, cost);
      queue.push({ ix, iy, direction, cost, priority: cost + distance(to, end), previous: current });
    }
  }
  if (!winner) return undefined;
  const points: Point[] = [];
  for (let state: State | undefined = winner; state; state = state.previous) points.push(point(state.ix, state.iy));
  return points.reverse();
}

function roundedPath(points: Point[]) {
  const corners: Point[] = [];
  for (const next of points) {
    if (corners.length && distance(corners[corners.length - 1], next) < EPSILON) continue;
    while (corners.length >= 2) {
      const a = corners[corners.length - 2];
      const b = corners[corners.length - 1];
      if (Math.abs(distance(a, b) + distance(b, next) - distance(a, next)) > EPSILON
        || (a.x !== b.x || b.x !== next.x) && (a.y !== b.y || b.y !== next.y)) break;
      corners.pop();
    }
    corners.push(next);
  }
  const toward = (from: Point, to: Point, by: number): Point => {
    const ratio = by / distance(from, to);
    return { x: from.x + (to.x - from.x) * ratio, y: from.y + (to.y - from.y) * ratio };
  };
  let path = `M ${corners[0].x} ${corners[0].y}`;
  for (let i = 1; i < corners.length - 1; i++) {
    const corner = corners[i];
    const radius = Math.min(11, distance(corners[i - 1], corner) / 2, distance(corner, corners[i + 1]) / 2);
    const entry = toward(corner, corners[i - 1], radius);
    const exit = toward(corner, corners[i + 1], radius);
    path += ` L ${entry.x} ${entry.y} Q ${corner.x} ${corner.y} ${exit.x} ${exit.y}`;
  }
  const last = corners[corners.length - 1];
  return `${path} L ${last.x} ${last.y}`;
}

export function directWire(x1: number, y1: number, x2: number, y2: number) {
  return curvePath(bezier({ x: x1, y: y1 }, { x: x2, y: y2 }));
}

export function wireRoute(x1: number, y1: number, x2: number, y2: number, from: string, to: string,
  frames: FrameBounds[], groups: GroupBounds[]) {
  const start = { x: x1, y: y1 };
  const end = { x: x2, y: y2 };
  const curve = bezier(start, end);
  const unrelatedGroups = groups.filter((group) => !group.members.has(from) && !group.members.has(to));
  const relatedGroups = groups.filter((group) => group.members.has(from) || group.members.has(to));
  const outside = [
    ...frames.filter((frame) => frame.id !== from && frame.id !== to),
    ...unrelatedGroups,
  ].map((box) => inflate(box, CLEARANCE));
  if (x2 - x1 >= 12 && clearCurve(curve, outside, relatedGroups)) return curvePath(curve);

  const source = frames.find((frame) => frame.id === from);
  const target = frames.find((frame) => frame.id === to);
  const depart = { x: Math.max(x1 + CLEARANCE, (source?.right ?? x1) + CLEARANCE), y: y1 };
  const approach = { x: Math.min(x2 - CLEARANCE, (target?.left ?? x2) - CLEARANCE), y: y2 };
  const obstacles = [...outside, ...[source, target].flatMap((rect) => rect ? [inflate(rect, CLEARANCE)] : [])];
  const routed = search(depart, approach, obstacles, relatedGroups);
  if (routed && !outside.some((rect) => intersects(start, depart, rect) || intersects(approach, end, rect))) {
    return roundedPath([start, ...routed, end]);
  }
  // Overlapping cards can make collision-free routing geometrically impossible.
  return curvePath(curve);
}
