export interface EdgePoint {
  x: number;
  y: number;
}

export interface EdgeObstacle {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface SearchNode {
  x: number;
  y: number;
  direction: number;
  cost: number;
  estimate: number;
  key: string;
}

const DIRECTIONS = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
];

/**
 * Find an orthogonal route between two node boundaries using A* on a
 * bounded grid. Thought cards are expanded by clearance before routing.
 */
export function routeAroundObstacles(
  start: EdgePoint,
  end: EdgePoint,
  obstacles: readonly EdgeObstacle[],
  gridSize = 24,
  clearance = 16,
): EdgePoint[] {
  if (obstacles.length === 0) return [start, end];

  const margin = 360;
  const minX = Math.min(start.x, end.x) - margin;
  const maxX = Math.max(start.x, end.x) + margin;
  const minY = Math.min(start.y, end.y) - margin;
  const maxY = Math.max(start.y, end.y) + margin;
  const minGridX = Math.floor((minX - start.x) / gridSize);
  const maxGridX = Math.ceil((maxX - start.x) / gridSize);
  const minGridY = Math.floor((minY - start.y) / gridSize);
  const maxGridY = Math.ceil((maxY - start.y) / gridSize);

  // Avoid unbounded work for unusually distant or malformed coordinates.
  if ((maxGridX - minGridX + 1) * (maxGridY - minGridY + 1) > 120_000) {
    return [start, end];
  }

  const expanded = obstacles.map((obstacle) => ({
    left: obstacle.x - clearance,
    right: obstacle.x + obstacle.width + clearance,
    top: obstacle.y - clearance,
    bottom: obstacle.y + obstacle.height + clearance,
  }));

  const pointBlocked = (x: number, y: number): boolean =>
    expanded.some((rect) => x > rect.left && x < rect.right && y > rect.top && y < rect.bottom);

  const segmentBlocked = (from: EdgePoint, to: EdgePoint): boolean =>
    expanded.some((rect) => {
      if (from.y === to.y) {
        return (
          from.y > rect.top &&
          from.y < rect.bottom &&
          Math.max(Math.min(from.x, to.x), rect.left) < Math.min(Math.max(from.x, to.x), rect.right)
        );
      }
      return (
        from.x > rect.left &&
        from.x < rect.right &&
        Math.max(Math.min(from.y, to.y), rect.top) < Math.min(Math.max(from.y, to.y), rect.bottom)
      );
    });

  const goalX = Math.round((end.x - start.x) / gridSize);
  const goalY = Math.round((end.y - start.y) / gridSize);
  const startKey = '0,0,4';
  const goalKey = (x: number, y: number, direction: number): string => `${x},${y},${direction}`;
  const heuristic = (x: number, y: number): number =>
    (Math.abs(goalX - x) + Math.abs(goalY - y)) * gridSize;
  const toPoint = (x: number, y: number): EdgePoint => ({
    x: start.x + x * gridSize,
    y: start.y + y * gridSize,
  });

  const open: SearchNode[] = [];
  const push = (node: SearchNode): void => {
    open.push(node);
    let index = open.length - 1;
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (open[parent].estimate <= node.estimate) break;
      open[index] = open[parent];
      index = parent;
    }
    open[index] = node;
  };
  const pop = (): SearchNode | undefined => {
    const first = open[0];
    const last = open.pop();
    if (!first || !last || open.length === 0) return first;
    let index = 0;
    while (true) {
      const left = index * 2 + 1;
      const right = left + 1;
      if (left >= open.length) break;
      const child =
        right < open.length && open[right].estimate < open[left].estimate ? right : left;
      if (open[child].estimate >= last.estimate) break;
      open[index] = open[child];
      index = child;
    }
    open[index] = last;
    return first;
  };

  const distances = new Map<string, number>([[startKey, 0]]);
  const previous = new Map<string, string>();
  push({ x: 0, y: 0, direction: 4, cost: 0, estimate: heuristic(0, 0), key: startKey });
  let reached: string | undefined;
  let visited = 0;

  while (open.length && visited < 120_000) {
    const current = pop()!;
    if (current.cost !== distances.get(current.key)) continue;
    visited++;
    if (current.x === goalX && current.y === goalY) {
      reached = current.key;
      break;
    }

    for (let direction = 0; direction < DIRECTIONS.length; direction++) {
      const delta = DIRECTIONS[direction];
      const x = current.x + delta.x;
      const y = current.y + delta.y;
      const point = toPoint(x, y);
      const from = toPoint(current.x, current.y);
      if (
        x < minGridX ||
        x > maxGridX ||
        y < minGridY ||
        y > maxGridY ||
        pointBlocked(point.x, point.y) ||
        segmentBlocked(from, point)
      ) {
        continue;
      }

      const key = goalKey(x, y, direction);
      const bendCost = current.direction === 4 || current.direction === direction ? 0 : 20;
      const cost = current.cost + gridSize + bendCost;
      if (cost >= (distances.get(key) ?? Number.POSITIVE_INFINITY)) continue;
      distances.set(key, cost);
      previous.set(key, current.key);
      push({ x, y, direction, cost, estimate: cost + heuristic(x, y), key });
    }
  }

  if (!reached) return [start, end];

  const cells: EdgePoint[] = [];
  let key: string | undefined = reached;
  while (key && key !== startKey) {
    const [x, y] = key.split(',').map(Number);
    cells.push(toPoint(x, y));
    key = previous.get(key);
  }
  cells.reverse();

  const goalPoint = toPoint(goalX, goalY);
  let terminalPoints: EdgePoint[] = [end];
  if (goalPoint.x !== end.x && goalPoint.y !== end.y) {
    const horizontalThenVertical = { x: end.x, y: goalPoint.y };
    const verticalThenHorizontal = { x: goalPoint.x, y: end.y };
    if (
      !segmentBlocked(goalPoint, horizontalThenVertical) &&
      !segmentBlocked(horizontalThenVertical, end)
    ) {
      terminalPoints = [horizontalThenVertical, end];
    } else if (
      !segmentBlocked(goalPoint, verticalThenHorizontal) &&
      !segmentBlocked(verticalThenHorizontal, end)
    ) {
      terminalPoints = [verticalThenHorizontal, end];
    } else if (segmentBlocked(goalPoint, end)) {
      return [start, end];
    }
  }

  const points = [start, ...cells, ...terminalPoints];
  const simplified: EdgePoint[] = [];
  for (const point of points) {
    const previousPoint = simplified[simplified.length - 1];
    const beforePrevious = simplified[simplified.length - 2];
    if (
      previousPoint &&
      beforePrevious &&
      ((beforePrevious.x === previousPoint.x && previousPoint.x === point.x) ||
        (beforePrevious.y === previousPoint.y && previousPoint.y === point.y))
    ) {
      simplified[simplified.length - 1] = point;
    } else if (!previousPoint || previousPoint.x !== point.x || previousPoint.y !== point.y) {
      simplified.push(point);
    }
  }
  return simplified;
}

/** Convert an obstacle-aware route into a smooth SVG curve with flowing endpoint transitions. */
export function buildCurvedRoutePath(points: readonly EdgePoint[], radius = 44): string {
  if (points.length === 0) return '';
  let path = `M ${points[0].x} ${points[0].y}`;
  if (points.length === 1) return path;
  if (points.length === 2) return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;

  const direction = (from: EdgePoint, to: EdgePoint): EdgePoint => {
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    return { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
  };
  const offset = (point: EdgePoint, vector: EdgePoint, distance: number): EdgePoint => ({
    x: point.x + vector.x * distance,
    y: point.y + vector.y * distance,
  });

  // Consume the source lead-in as the first half of a cubic transition. This
  // avoids a short straight stub followed by a separately rounded corner.
  if (points.length === 3) {
    const startDirection = direction(points[0], points[1]);
    const endDirection = direction(points[2], points[1]);
    const handle = Math.min(radius, Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y),
      Math.hypot(points[2].x - points[1].x, points[2].y - points[1].y));
    const control1 = offset(points[0], startDirection, handle);
    const control2 = offset(points[2], endDirection, handle);
    return `${path} C ${control1.x} ${control1.y}, ${control2.x} ${control2.y}, ${points[2].x} ${points[2].y}`;
  }

  const first = points[0];
  const firstLead = points[1];
  const firstNext = points[2];
  const firstDirection = direction(first, firstLead);
  const firstOutgoing = direction(firstLead, firstNext);
  const firstLength = Math.hypot(firstLead.x - first.x, firstLead.y - first.y);
  const firstNextLength = Math.hypot(firstNext.x - firstLead.x, firstNext.y - firstLead.y);
  const firstRounding = Math.min(radius, firstLength, firstNextLength / 2);
  const firstExit = offset(firstLead, firstOutgoing, firstRounding);
  const firstHandle = Math.min(firstLength, firstRounding) * 0.9;
  const firstControl1 = offset(first, firstDirection, firstHandle);
  const firstControl2 = offset(firstExit, firstOutgoing, -firstHandle);
  path += ` C ${firstControl1.x} ${firstControl1.y}, ${firstControl2.x} ${firstControl2.y}, ${firstExit.x} ${firstExit.y}`;

  // Smooth only the interior obstacle-avoidance turns. The long spans between
  // these transitions remain straight instead of accumulating tiny bends.
  for (let index = 2; index < points.length - 2; index++) {
    const before = points[index - 1];
    const corner = points[index];
    const after = points[index + 1];
    const incomingLength = Math.hypot(corner.x - before.x, corner.y - before.y);
    const outgoingLength = Math.hypot(after.x - corner.x, after.y - corner.y);
    const rounding = Math.min(radius, incomingLength / 2, outgoingLength / 2);
    if (rounding <= 0) continue;
    const incomingDirection = direction(before, corner);
    const outgoingDirection = direction(corner, after);
    const incoming = offset(corner, incomingDirection, -rounding);
    const outgoing = offset(corner, outgoingDirection, rounding);
    const handle = rounding * 0.5522847498;
    const control1 = offset(incoming, incomingDirection, handle);
    const control2 = offset(outgoing, outgoingDirection, -handle);
    path += ` L ${incoming.x} ${incoming.y} C ${control1.x} ${control1.y}, ${control2.x} ${control2.y}, ${outgoing.x} ${outgoing.y}`;
  }

  // Finish with a cubic that reaches the destination edge itself. Its final
  // tangent follows the node's outward normal, so there is no rounded-corner
  // artifact followed by a short straight segment into the node.
  const last = points[points.length - 1];
  const endLead = points[points.length - 2];
  const beforeEndLead = points[points.length - 3];
  const endIncoming = direction(beforeEndLead, endLead);
  const endDirection = direction(endLead, last);
  const endIncomingLength = Math.hypot(endLead.x - beforeEndLead.x, endLead.y - beforeEndLead.y);
  const endLength = Math.hypot(last.x - endLead.x, last.y - endLead.y);
  const endRounding = Math.min(radius, endIncomingLength / 2, endLength);
  const endEntry = offset(endLead, endIncoming, -endRounding);
  const endHandle = Math.min(endLength, endRounding) * 0.9;
  const endControl1 = offset(endEntry, endIncoming, endHandle);
  const endControl2 = offset(last, endDirection, -endHandle);
  path += ` L ${endEntry.x} ${endEntry.y} C ${endControl1.x} ${endControl1.y}, ${endControl2.x} ${endControl2.y}, ${last.x} ${last.y}`;
  return path;
}
