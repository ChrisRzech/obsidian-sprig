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

/** Convert an obstacle-aware route into a smooth SVG curve with broad, cubic bends. */
export function buildCurvedRoutePath(points: readonly EdgePoint[], radius = 44): string {
  if (points.length === 0) return '';
  let path = `M ${points[0].x} ${points[0].y}`;
  if (points.length === 1) return path;

  for (let index = 1; index < points.length - 1; index++) {
    const before = points[index - 1];
    const corner = points[index];
    const after = points[index + 1];
    const incomingLength = Math.hypot(corner.x - before.x, corner.y - before.y);
    const outgoingLength = Math.hypot(after.x - corner.x, after.y - corner.y);
    const rounding = Math.min(radius, incomingLength / 2, outgoingLength / 2);
    if (rounding <= 0) continue;
    const incoming = {
      x: corner.x - ((corner.x - before.x) / incomingLength) * rounding,
      y: corner.y - ((corner.y - before.y) / incomingLength) * rounding,
    };
    const outgoing = {
      x: corner.x + ((after.x - corner.x) / outgoingLength) * rounding,
      y: corner.y + ((after.y - corner.y) / outgoingLength) * rounding,
    };
    const incomingDirection = {
      x: (corner.x - before.x) / incomingLength,
      y: (corner.y - before.y) / incomingLength,
    };
    const outgoingDirection = {
      x: (after.x - corner.x) / outgoingLength,
      y: (after.y - corner.y) / outgoingLength,
    };
    const handle = rounding * 0.5522847498;
    const control1 = {
      x: incoming.x + incomingDirection.x * handle,
      y: incoming.y + incomingDirection.y * handle,
    };
    const control2 = {
      x: outgoing.x - outgoingDirection.x * handle,
      y: outgoing.y - outgoingDirection.y * handle,
    };
    path += ` L ${incoming.x} ${incoming.y} C ${control1.x} ${control1.y}, ${control2.x} ${control2.y}, ${outgoing.x} ${outgoing.y}`;
  }

  const last = points[points.length - 1];
  path += ` L ${last.x} ${last.y}`;
  return path;
}
