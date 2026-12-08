import {
  OFFICE_BOUNDS,
  OFFICE_WALLS,
  STATIC_OBSTACLES,
} from '../../shared/officeLayout.js';
import { COMPANY_ROSTER } from '../../shared/roster.js';
import type { Vec2 } from '../../shared/types.js';

interface GridNode {
  gx: number;
  gz: number;
  g: number;
  f: number;
  parent: GridNode | null;
}

export class OfficePathfinder {
  private readonly cols: number;
  private readonly rows: number;
  private readonly cellSize: number;
  private readonly blocked: Uint8Array;

  constructor() {
    this.cellSize = OFFICE_BOUNDS.cellSize;
    this.cols = Math.ceil(
      (OFFICE_BOUNDS.maxX - OFFICE_BOUNDS.minX) / this.cellSize
    );
    this.rows = Math.ceil(
      (OFFICE_BOUNDS.maxZ - OFFICE_BOUNDS.minZ) / this.cellSize
    );
    this.blocked = new Uint8Array(this.cols * this.rows);
    this.buildGrid();
  }

  private buildGrid(): void {
    const pad = 0.35;

    for (const wall of OFFICE_WALLS) {
      this.markRect(
        wall.x,
        wall.z,
        wall.width + pad * 2,
        wall.depth + pad * 2
      );
    }

    for (const obs of STATIC_OBSTACLES) {
      this.markRect(obs.x, obs.z, obs.width + pad, obs.depth + pad);
    }

    // Desk rectangles sit slightly in front of each agent's standing chair position
    for (const agent of COMPANY_ROSTER) {
      const forwardX = Math.sin(agent.deskFacing);
      const forwardZ = Math.cos(agent.deskFacing);
      const deskCenterX = agent.deskPos.x + forwardX * 0.85;
      const deskCenterZ = agent.deskPos.z + forwardZ * 0.85;
      const isRotated = Math.abs(forwardX) > 0.5;
      this.markRect(
        deskCenterX,
        deskCenterZ,
        isRotated ? 0.9 : 1.7,
        isRotated ? 1.7 : 0.9
      );
    }
  }

  private markRect(cx: number, cz: number, width: number, depth: number): void {
    const minX = cx - width / 2;
    const maxX = cx + width / 2;
    const minZ = cz - depth / 2;
    const maxZ = cz + depth / 2;

    const gx0 = Math.max(0, this.worldToGx(minX));
    const gx1 = Math.min(this.cols - 1, this.worldToGx(maxX));
    const gz0 = Math.max(0, this.worldToGz(minZ));
    const gz1 = Math.min(this.rows - 1, this.worldToGz(maxZ));

    for (let gz = gz0; gz <= gz1; gz++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        this.blocked[gz * this.cols + gx] = 1;
      }
    }
  }

  private worldToGx(x: number): number {
    return Math.floor((x - OFFICE_BOUNDS.minX) / this.cellSize);
  }

  private worldToGz(z: number): number {
    return Math.floor((z - OFFICE_BOUNDS.minZ) / this.cellSize);
  }

  private gxToWorld(gx: number): number {
    return OFFICE_BOUNDS.minX + (gx + 0.5) * this.cellSize;
  }

  private gzToWorld(gz: number): number {
    return OFFICE_BOUNDS.minZ + (gz + 0.5) * this.cellSize;
  }

  private inBounds(gx: number, gz: number): boolean {
    return gx >= 0 && gx < this.cols && gz >= 0 && gz < this.rows;
  }

  private isWalkable(gx: number, gz: number): boolean {
    return this.inBounds(gx, gz) && this.blocked[gz * this.cols + gx] === 0;
  }

  private findNearestWalkable(gx: number, gz: number): [number, number] {
    if (this.isWalkable(gx, gz)) return [gx, gz];
    for (let r = 1; r <= 6; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          const nx = gx + dx;
          const nz = gz + dz;
          if (this.isWalkable(nx, nz)) return [nx, nz];
        }
      }
    }
    return [gx, gz];
  }

  public findPath(start: Vec2, goal: Vec2): Vec2[] {
    const [sgx, sgz] = this.findNearestWalkable(
      this.worldToGx(start.x),
      this.worldToGz(start.z)
    );
    const [ggx, ggz] = this.findNearestWalkable(
      this.worldToGx(goal.x),
      this.worldToGz(goal.z)
    );

    if (sgx === ggx && sgz === ggz) {
      return [goal];
    }

    const open: GridNode[] = [
      {
        gx: sgx,
        gz: sgz,
        g: 0,
        f: Math.hypot(ggx - sgx, ggz - sgz),
        parent: null,
      },
    ];
    const bestG = new Map<number, number>();
    const closed = new Set<number>();
    bestG.set(sgz * this.cols + sgx, 0);

    const dirs: Array<[number, number, number]> = [
      [1, 0, 1],
      [-1, 0, 1],
      [0, 1, 1],
      [0, -1, 1],
      [1, 1, 1.414],
      [1, -1, 1.414],
      [-1, 1, 1.414],
      [-1, -1, 1.414],
    ];

    let iterations = 0;
    const maxIterations = 5000;

    while (open.length > 0 && iterations < maxIterations) {
      iterations++;
      let bestIdx = 0;
      for (let i = 1; i < open.length; i++) {
        if (open[i].f < open[bestIdx].f) bestIdx = i;
      }

      const current = open.splice(bestIdx, 1)[0];
      const key = current.gz * this.cols + current.gx;

      if (current.gx === ggx && current.gz === ggz) {
        const raw: Vec2[] = [];
        let node: GridNode | null = current;
        while (node) {
          raw.push({
            x: this.gxToWorld(node.gx),
            z: this.gzToWorld(node.gz),
          });
          node = node.parent;
        }
        raw.reverse();
        raw[raw.length - 1] = goal;
        return this.smoothPath(raw);
      }

      closed.add(key);

      for (const [dx, dz, cost] of dirs) {
        const nx = current.gx + dx;
        const nz = current.gz + dz;
        if (!this.isWalkable(nx, nz)) continue;

        // Prevent diagonal corner cutting across blocked cells
        if (dx !== 0 && dz !== 0) {
          if (
            !this.isWalkable(current.gx + dx, current.gz) ||
            !this.isWalkable(current.gx, current.gz + dz)
          ) {
            continue;
          }
        }

        const nKey = nz * this.cols + nx;
        if (closed.has(nKey)) continue;

        const tentativeG = current.g + cost;
        const prevG = bestG.get(nKey);
        if (prevG !== undefined && tentativeG >= prevG) continue;

        bestG.set(nKey, tentativeG);
        open.push({
          gx: nx,
          gz: nz,
          g: tentativeG,
          f: tentativeG + Math.hypot(ggx - nx, ggz - nz),
          parent: current,
        });
      }
    }

    return [goal];
  }

  private hasLineOfSight(a: Vec2, b: Vec2): boolean {
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(2, Math.ceil(dist / (this.cellSize * 0.5)));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      if (!this.isWalkable(this.worldToGx(x), this.worldToGz(z))) {
        return false;
      }
    }
    return true;
  }

  private smoothPath(points: Vec2[]): Vec2[] {
    if (points.length <= 2) return points;
    const smoothed: Vec2[] = [points[0]];
    let anchor = 0;

    while (anchor < points.length - 1) {
      let furthest = points.length - 1;
      for (let i = points.length - 1; i > anchor + 1; i--) {
        if (this.hasLineOfSight(points[anchor], points[i])) {
          furthest = i;
          break;
        }
      }
      smoothed.push(points[furthest]);
      anchor = furthest;
    }

    // Drop the starting point so agent moves directly to first waypoint
    return smoothed.slice(1);
  }
}
