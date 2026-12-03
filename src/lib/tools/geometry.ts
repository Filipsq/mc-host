// Small calculators for players: Nether portal coordinates and block circles and spheres.

/** Overworld ↔ Nether: the Nether is 8 times smaller on X and Z; Y stays the same. */
export function toNether(x: number, z: number) {
  return { x: Math.floor(x / 8), z: Math.floor(z / 8) };
}
export function toOverworld(x: number, z: number) {
  return { x: x * 8, z: z * 8 };
}

/**
 * Blocks of a circle `diameter` wide, as rows of booleans. Filled draws a disc; otherwise only
 * the ring is drawn, `thick` blocks wide, and every block touches the next one by a side.
 */
export function circle(diameter: number, filled: boolean, thick = false): boolean[][] {
  const d = Math.min(Math.max(Math.round(diameter) || 1, 1), 256);
  const r = d / 2;
  const inside = (x: number, y: number, rad: number) => {
    const dx = x + 0.5 - r;
    const dy = y + 0.5 - r;
    return dx * dx + dy * dy <= rad * rad;
  };
  const grid = Array.from({ length: d }, (_, y) => Array.from({ length: d }, (_, x) => inside(x, y, r)));
  if (filled) return grid;
  // A ring block is inside the circle with an outside neighbour (side neighbours only for a thin line).
  return grid.map((row, y) =>
    row.map((on, x) => {
      if (!on) return false;
      const n = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      const diag = thick ? [[1, 1], [1, -1], [-1, 1], [-1, -1]] : [];
      return [...n, ...diag].some(([ox, oy]) => !grid[y + oy]?.[x + ox]);
    }),
  );
}

/** One horizontal layer of a sphere: the circle cut `layer` blocks from the bottom. */
export function sphereLayer(diameter: number, layer: number, filled: boolean): boolean[][] {
  const d = Math.min(Math.max(Math.round(diameter) || 1, 1), 256);
  const r = d / 2;
  const dy = layer + 0.5 - r;
  const cut = r * r - dy * dy;
  if (cut <= 0) return Array.from({ length: d }, () => Array(d).fill(false));
  const inside = (x: number, z: number, y = dy) => {
    const dx = x + 0.5 - r;
    const dz = z + 0.5 - r;
    return dx * dx + dz * dz + y * y <= r * r;
  };
  return Array.from({ length: d }, (_, z) =>
    Array.from({ length: d }, (_, x) => {
      if (!inside(x, z)) return false;
      if (filled) return true;
      // A shell block has an outside neighbour, also above or below.
      return [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].some(([ox, oz, oy]) => !inside(x + ox, z + oz, dy + oy));
    }),
  );
}

export const countBlocks = (grid: boolean[][]) => grid.reduce((n, row) => n + row.filter(Boolean).length, 0);
