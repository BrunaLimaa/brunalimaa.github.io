/**
 * level.js — the world map for "WORLD 1-1: THE PINK STACK" (pure data, no DOM).
 *
 * The level is a grid of 16px tiles, ROWS tall. Rows 0..9 are open air, the ground
 * surface is the top of row GROUND_ROW (10) and the ground is 2 rows thick.
 * Everything is original: pink frosting bricks, rainbow one-way bridges, code blocks.
 */
export const T = { EMPTY: 0, GROUND: 1, BRICK: 2, ONEWAY: 3, BLOCK: 4 };
export const isSolidTile = (t) => t === T.GROUND || t === T.BRICK || t === T.BLOCK;

export const ROWS = 12;
export const GROUND_ROW = 10;
export const COLS = 132;

/** Block kinds: the glyph shown on an active bonus block. */
export const BLOCK_KINDS = ['code', 'brace', 'heart'];

/**
 * Build a fresh level instance (call again to reset).
 * @returns {{cols:number, rows:number, widthPx:number, heightPx:number, groundY:number,
 *   tiles:Uint8Array, tileAt:(tx:number,ty:number)=>number, setTile:Function,
 *   blocks:Array, coins:Array, mobs:Array, decor:Array, start:{x:number,y:number}, gate:{x:number,y:number,w:number,h:number}}}
 */
export function buildLevel() {
  const cols = COLS, rows = ROWS, TILE = 16;
  const tiles = new Uint8Array(cols * rows);
  const set = (tx, ty, t) => { if (tx >= 0 && tx < cols && ty >= 0 && ty < rows) tiles[ty * cols + tx] = t; };
  const fill = (x0, x1, y0, y1, t) => { for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) set(x, y, t); };

  // ground everywhere…
  fill(0, cols - 1, GROUND_ROW, rows - 1, T.GROUND);
  // …except a few small gaps ("stack overflows")
  const pits = [[31, 33], [61, 66], [107, 108]];
  for (const [a, b] of pits) fill(a, b, GROUND_ROW, rows - 1, T.EMPTY);

  const blocks = [];
  const block = (tx, ty, kind) => { set(tx, ty, T.BLOCK); blocks.push({ tx, ty, kind, used: false, bumpT: 0, respawnT: 0 }); };
  const oneway = (x0, x1, ty) => fill(x0, x1, ty, ty, T.ONEWAY);
  const coins = [];
  const coin = (tx, ty) => coins.push({ x: tx * TILE + 4, y: ty * TILE + 2, w: 8, h: 12, taken: false, respawnT: 0, phase: (tx * 0.37) % 1 });
  const coinRow = (x0, x1, ty) => { for (let x = x0; x <= x1; x++) coin(x, ty); };

  // --- screen 1: hello world ------------------------------------------
  block(9, 6, 'code'); block(10, 6, 'brace'); block(11, 6, 'code');
  coinRow(15, 17, 9);
  oneway(22, 26, 7);
  coinRow(22, 26, 6);
  block(24, 3, 'heart');
  // jump the first overflow
  coin(32, 7);
  // --- screen 2: the brick stairs --------------------------------------
  set(44, 9, T.BRICK);
  fill(45, 45, 8, 9, T.BRICK);
  fill(46, 46, 7, 9, T.BRICK);
  block(50, 6, 'brace'); block(51, 6, 'code'); block(52, 6, 'heart'); block(53, 6, 'code');
  coinRow(55, 57, 9);
  // rainbow bridge across a wide overflow (arched)
  oneway(60, 60, GROUND_ROW); oneway(67, 67, GROUND_ROW);
  oneway(61, 66, 9);
  coinRow(62, 65, 7);
  // --- screen 3: up into the cloud layer --------------------------------
  oneway(76, 79, 7);
  oneway(82, 85, 4);
  coinRow(82, 85, 3);
  block(84, 0, 'heart');
  oneway(88, 91, 7);
  coinRow(93, 95, 9);
  // --- screen 4: final sprint -------------------------------------------
  block(99, 6, 'code'); block(100, 6, 'brace'); block(101, 6, 'code');
  set(104, 9, T.BRICK); fill(105, 105, 8, 9, T.BRICK);
  for (let i = 0; i < 7; i++) coin(110 + i, i < 3 ? 8 - i : i < 4 ? 5 : 3 + i - 1);
  oneway(118, 120, 7);
  block(119, 3, 'brace');

  // mobs: type, tile x, tile y (feet row for walkers), patrol range in tiles
  const mobSpawns = [
    ['bug', 19, 9, 14, 29],
    ['null', 39, 6, 35, 47],
    ['merge', 56, 9, 48, 59],
    ['bug', 70, 9, 68, 75],
    ['err404', 72, 3, 66, 82],
    ['spaghetti', 92, 9, 87, 98],
    ['bug', 97, 9, 87, 103],
    ['null', 113, 5, 109, 121],
    ['spaghetti', 115, 9, 110, 124],
  ];

  const decor = [
    { kind: 'sign', tx: 2, text: 'main()' },
    { kind: 'sign', tx: 58, text: 'git pull' },
    { kind: 'sign', tx: 102, text: 'TODO' },
    { kind: 'semi', tx: 6 }, { kind: 'semi', tx: 28 }, { kind: 'semi', tx: 41 }, { kind: 'semi', tx: 71 },
    { kind: 'semi', tx: 96 }, { kind: 'semi', tx: 112 },
    { kind: 'tree', tx: 13 }, { kind: 'tree', tx: 36 }, { kind: 'tree', tx: 80 }, { kind: 'tree', tx: 125 },
  ];

  const level = {
    cols, rows, tiles, widthPx: cols * TILE, heightPx: rows * TILE, groundY: GROUND_ROW * TILE,
    tileAt(tx, ty) {
      if (tx < 0 || tx >= cols) return T.BRICK; // world edges are walls
      if (ty < 0 || ty >= rows) return T.EMPTY;
      return tiles[ty * cols + tx];
    },
    setTile: set,
    blocks, coins, mobSpawns, decor, pits,
    start: { x: 3 * TILE, y: GROUND_ROW * TILE - 22 },
    gate: { x: 126 * TILE, y: (GROUND_ROW - 3) * TILE, w: 3 * TILE, h: 3 * TILE },
  };
  return level;
}

/** Find the block at a tile position, or undefined. */
export function blockAt(level, tx, ty) {
  return level.blocks.find((b) => b.tx === tx && b.ty === ty);
}
