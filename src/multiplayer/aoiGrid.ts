export interface AoiEntry {
  id: string;
  x: number;
  z: number;
}

export interface AoiQueryResult {
  id: string;
  x: number;
  z: number;
  distSq: number;
}

/**
 * 16m 固定单元格空间哈希网格 AOI 裁剪器：
 * - O(1) 增量插入 / 更新 / 删除
 * - queryRadius(x, z, radius) 仅扫描相交桶，保证百人同服低延迟裁剪
 * - queryNearest(x, z, radius, maxCount) 供空间语音 28m 内最多 8 路最近说话人筛选
 */
export class AoiGrid {
  readonly cellSize: number;
  private readonly invCellSize: number;
  private readonly entries = new Map<string, { x: number; z: number; key: string }>();
  private readonly buckets = new Map<string, Set<string>>();

  constructor(cellSize = 16) {
    this.cellSize = Math.max(1, cellSize);
    this.invCellSize = 1 / this.cellSize;
  }

  private bucketKey(cx: number, cz: number): string {
    return `${cx},${cz}`;
  }

  private cellCoord(v: number): number {
    return Math.floor(v * this.invCellSize);
  }

  upsert(id: string, x: number, z: number): void {
    const cx = this.cellCoord(x);
    const cz = this.cellCoord(z);
    const nextKey = this.bucketKey(cx, cz);
    const prev = this.entries.get(id);

    if (prev) {
      prev.x = x;
      prev.z = z;
      if (prev.key === nextKey) {
        return;
      }
      const oldBucket = this.buckets.get(prev.key);
      if (oldBucket) {
        oldBucket.delete(id);
        if (oldBucket.size === 0) {
          this.buckets.delete(prev.key);
        }
      }
      prev.key = nextKey;
    } else {
      this.entries.set(id, { x, z, key: nextKey });
    }

    let bucket = this.buckets.get(nextKey);
    if (!bucket) {
      bucket = new Set<string>();
      this.buckets.set(nextKey, bucket);
    }
    bucket.add(id);
  }

  remove(id: string): boolean {
    const prev = this.entries.get(id);
    if (!prev) return false;
    this.entries.delete(id);
    const bucket = this.buckets.get(prev.key);
    if (bucket) {
      bucket.delete(id);
      if (bucket.size === 0) {
        this.buckets.delete(prev.key);
      }
    }
    return true;
  }

  clear(): void {
    this.entries.clear();
    this.buckets.clear();
  }

  get size(): number {
    return this.entries.size;
  }

  has(id: string): boolean {
    return this.entries.has(id);
  }

  queryRadius(x: number, z: number, radius: number): AoiQueryResult[] {
    if (radius < 0) return [];
    const rSq = radius * radius;
    const minCx = this.cellCoord(x - radius);
    const maxCx = this.cellCoord(x + radius);
    const minCz = this.cellCoord(z - radius);
    const maxCz = this.cellCoord(z + radius);
    const results: AoiQueryResult[] = [];

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const bucket = this.buckets.get(this.bucketKey(cx, cz));
        if (!bucket) continue;
        for (const id of bucket) {
          const item = this.entries.get(id);
          if (!item) continue;
          const dx = item.x - x;
          const dz = item.z - z;
          const distSq = dx * dx + dz * dz;
          if (distSq <= rSq) {
            results.push({ id, x: item.x, z: item.z, distSq });
          }
        }
      }
    }

    return results;
  }

  queryNearest(
    x: number,
    z: number,
    radius: number,
    maxCount: number,
    excludeId?: string,
  ): AoiQueryResult[] {
    if (maxCount <= 0) return [];
    const inRange = this.queryRadius(x, z, radius);
    const filtered = excludeId
      ? inRange.filter((item) => item.id !== excludeId)
      : inRange;
    filtered.sort((a, b) => a.distSq - b.distSq);
    return filtered.length > maxCount ? filtered.slice(0, maxCount) : filtered;
  }
}
