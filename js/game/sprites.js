/**
 * sprites.js — original pixel art for the mini-game, authored as character maps and
 * rasterised once into small canvases. Palette matches css/theme.css.
 *
 * Nothing here is traced from or modelled on any existing game: the player is the
 * site's own chibi coder-girl avatar (dark hair, pink bow, lavender hoodie, laptop);
 * the mobs are programming jokes; blocks show </>, { } and a heart.
 */

export const PAL = {
  o: '#3A1240', // ink outline
  h: '#6B2A63', // hair
  g: '#9C4A8F', // hair highlight
  b: '#FF2E88', // bow
  e: '#FFA6D2', // bow light / bubble
  f: '#C2185B', // rose deep
  s: '#FFDCC8', // skin
  l: '#F2B8A0', // skin shade
  k: '#FF8FB8', // cheek
  w: '#FFFFFF',
  v: '#B79CFF', // hoodie lavender
  n: '#9479EA', // hoodie shade
  m: '#F4ECFF', // laptop
  p: '#6A3A72', // leggings
  r: '#FF4F9A', // shoes / rose
  q: '#FF4F9A',
  Q: '#FF8CC0',
  d: '#6A3A72',
  y: '#FFD84D',
  Y: '#F2A900',
  u: '#EFE6FA',
  U: '#C9B8E6',
  z: '#6B4FD8',
  a: '#FF8CC0',
  A: '#E0357F',
  c: '#7FD1FF',
  C: '#3E9BD6',
  t: '#7CF2C4',
};

/* ---------------------------------------------------------------- player (16x24) */
const HEAD = [
  '....ooooo.oo.oo.',
  '...ohhhhhobbfbbo',
  '..ohhgghhobefebo',
  '.ohgghhhhobbfbbo',
  '.ohghhhhhhhhhhho',
  'ohhhhhhhhhhhhhho',
  'ohhhhhsshsssshho',
  'ohhhhsssssssssho',
  'ohhhhssosssossho',
  'ohhhhssosssossho',
  'ohhhkksssfsskkho',
  'ohhhlssssssslhho',
  'ohhhhooooooohhho',
];
const HEAD_HURT = HEAD.slice();
HEAD_HURT[8] = 'ohhhhsoossoossho';
HEAD_HURT[9] = 'ohhhhsssssssssho';
HEAD_HURT[10] = 'ohhhkksssosskkho';
const HEAD_BLINK = HEAD.slice();
HEAD_BLINK[8] = 'ohhhhsssssssssho';
HEAD_BLINK[9] = 'ohhhhssosssossho';

const BODY = [
  '.ohhovvvvvvvohho',
  '..oovvvvvvvvvoo.',
  '..ovooooooooovo.',
  '..ovommbmbmmovo.',
  '..ovommbbbmmovo.',
  '..osommmbmmmoso.',
  '..onooooooooono.',
  '...onnnnnnnnno..',
];
const LEGS = {
  stand: ['....oppo.oppo...', '....oppo.oppo...', '...orrro.orrro..'],
  walk1: ['...oppo...oppo..', '..oppo.....oppo.', '.orrro.....orrro'],
  walk2: ['.....oppoppo....', '.....oppoppo....', '....orrrorrro...'],
  jump:  ['...oppo..oppo...', '..orrro..orrro..', '................'],
};

/* ---------------------------------------------------------------- mobs (16x16) */
const BUG = [
  '................',
  '................',
  '..o...o.........',
  '...o.o..........',
  '....o..oooooo...',
  '..oooooqqqqqqoo.',
  '.oddddoqQqqqqqqo',
  '.odwwdoqQqqqwwqo',
  '.odowdoqqqqqwwqo',
  '.oddddoqqwwqqqqo',
  '..ooooqqqwwqqqqo',
  '...oqqqqqqqqqqo.',
  '....oooooooooo..',
];
const BUG_LEGS = [['....o.o..o..o...', '...o.o..o..o....'], ['...o..o..o..o...', '....o..o..o..o..']];

const GHOST_TOP = [
  '................',
  '.....oooooo.....',
  '....ouuuuuuo....',
  '...ouuuuuuuuo...',
  '..ouuuuuuuuuuo..',
  '..ouuouuuuouuo..',
  '..ouuouuuuouuo..',
  '..oukuuuuuukuo..',
  '..ouuuuzzuuuuo..',
  '..ouuuzuzzuuuo..',
  '..ouuuzzuzuuuo..',
  '..ouuuuzzuuuuo..',
  '..ouuuuuuuuuuo..',
];
const GHOST_HEM = [['..ouuoouuoouuo..', '...oo..oo..oo...'], ['..oouuoouuoouo..', '..o..oo..oo..o..']];

const MERGE = [
  '................',
  '................',
  '................',
  '..ooooo..ooooo..',
  '.oaaaaao.occccco',
  'oaoaaoaoococcoco',
  'oaaaaaaoocccccco',
  'oaaaffaaaccCCcco',
  'oaaaaaaaacccccco',
  'oAaaaaaaacccccCo',
  'oAAaaaaaaccccCCo',
  '.oAAAAAACCCCCCo.',
  '..oooooooooooo..',
];

const CLOUD404 = [
  '................',
  '.....oooo.......',
  '...oouuuuoooo...',
  '..ouuuuuuuuuuo..',
  '.ouuuuuuuuuuuuo.',
  'ouuuuuuuuuuuuuuo',
  'ouuuuuuuuuuuuuuo',
  'ouuuuuuuuuuuuuuo',
  'ouuuuuuuuuuuuuuo',
  'ouuuuuuuuuuuuuuo',
  '.ouuuuuuuuuuuuo.',
  '..oUUUoooUUUUo..',
  '...ooo...oooo...',
];
// 3x5 pixel digits stamped onto the cloud
const DIGITS = { 4: ['o.o', 'o.o', 'ooo', '..o', '..o'], 0: ['ooo', 'o.o', 'o.o', 'o.o', 'ooo'] };
function stamp404(map) {
  const g = map.map((r) => r.split(''));
  [[4, 2], [0, 6], [4, 10]].forEach(([d, x0]) => DIGITS[d].forEach((row, y) => row.split('').forEach((c, x) => { if (c === 'o') g[5 + y][x0 + x] = 'z'; })));
  return g.map((r) => r.join(''));
}

const SPAGHETTI = [
  '................',
  '................',
  '....oooooooo....',
  '...oyYyoyyYyo...',
  '..oyoyyYoyoyyo..',
  '..oyywoyywoyyo..',
  '.oyYyyyyyyyyYyo.',
  '.oyyoyffyoyyyyo.',
  '.oyYyyffyyyoyYo.',
  '..oyyoyyyYyyoyo.',
  '..oyYyoyyyoyyo..',
];
const SPAG_LEGS = [['...oyo.oyo.oyo..', '...oyo..oyo.oyo.', '....o....o...o..'], ['..oyo.oyo.oyo...', '...oyo.oyo..oyo.', '...o...o....o...']];

/* ---------------------------------------------------------------- items */
const COIN = [ // from assets/coin.svg (8x12)
  '..oooo..',
  '.oyyyyo.',
  'oyWyyyYo',
  'oWyyYyYo',
  'oWyyYyYo',
  'oWyyYyYo',
  'oWyyYyYo',
  'oWyyYyYo',
  'oyyyYyYo',
  'oyyyyyYo',
  '.oyyyYo.',
  '..oooo..',
];
const HEART = [ // from assets/heart.svg (9x8)
  '.ooo.ooo.',
  'obwbobbbo',
  'owbbbbbbo',
  'obbbbbbfo',
  '.obbbbfo.',
  '..obbfo..',
  '...ofo...',
  '....o....',
];
const GLYPHS = {
  code: ['..o..oo..', '.o...o.o.', 'o...o...o', '.o.o...o.', '..oo..o..'],
  brace: ['.oo...oo.', '.o.....o.', 'o.......o', '.o.....o.', '.oo...oo.'],
  heart: ['.oo.oo.', 'ooooooo', 'ooooooo', '.ooooo.', '..ooo..', '...o...'],
};

const EXTRA_PAL = { W: '#FFF3B0' };

/** Rasterise a char map into a canvas. `pal` maps chars to colours; '.' is transparent. */
export function makeSprite(rows, pal = PAL) {
  const h = rows.length, w = Math.max(...rows.map((r) => r.length));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  for (let j = 0; j < h; j++) for (let i = 0; i < rows[j].length; i++) {
    const ch = rows[j][i];
    if (ch === '.' || ch === ' ') continue;
    const col = pal[ch] || EXTRA_PAL[ch];
    if (!col) continue;
    x.fillStyle = col; x.fillRect(i, j, 1, 1);
  }
  return c;
}

/** Tint every opaque pixel of a sprite (for the hurt flash). */
function tinted(src, color) {
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
  const x = c.getContext('2d'); x.drawImage(src, 0, 0);
  x.globalCompositeOperation = 'source-atop'; x.fillStyle = color; x.fillRect(0, 0, c.width, c.height);
  return c;
}

/** Validate maps (used by tests): every row of a sprite has the same width. */
export const RAW = { HEAD, BODY, LEGS, BUG, GHOST_TOP, MERGE, CLOUD404, SPAGHETTI, COIN, HEART };

let cache = null;
/** Build (once) and return every sprite canvas. */
export function getSprites() {
  if (cache) return cache;
  const P = (head, legs, bob = 0) => makeSprite([...(bob ? ['................'] : []), ...head, ...BODY, ...legs].slice(0, 24));
  const player = {
    idle: [P(HEAD, LEGS.stand), P(HEAD_BLINK, LEGS.stand)],
    walk: [P(HEAD, LEGS.walk1), P(HEAD, LEGS.walk2), P(HEAD, LEGS.walk1), P(HEAD, LEGS.walk2)],
    jump: P(HEAD, LEGS.jump),
    hurt: P(HEAD_HURT, LEGS.jump),
  };
  player.hurtFlash = tinted(player.hurt, 'rgba(255,255,255,.7)');
  const mobs = {
    bug: BUG_LEGS.map((l) => makeSprite([...BUG, ...l, '................'])),
    null: GHOST_HEM.map((l) => makeSprite([...GHOST_TOP, ...l, '................'])),
    merge: [makeSprite([...MERGE, '................', '................', '................'])],
    err404: [makeSprite([...stamp404(CLOUD404), '................', '................', '................'])],
    spaghetti: SPAG_LEGS.map((l) => makeSprite([...SPAGHETTI, ...l, '................', '................'])),
  };
  const coin = makeSprite(COIN, { ...PAL, W: '#FFF3B0' });
  const heart = makeSprite(HEART);
  const heartEmpty = makeSprite(HEART.map((r) => r.replace(/[bwf]/g, 'U')));
  const glyphs = Object.fromEntries(Object.entries(GLYPHS).map(([k, rows]) => [k, makeSprite(rows, { o: '#FFFFFF' })]));
  const glyphsInk = Object.fromEntries(Object.entries(GLYPHS).map(([k, rows]) => [k, makeSprite(rows, { o: '#3A1240' })]));
  cache = { player, mobs, coin, heart, heartEmpty, glyphs, glyphsInk };
  return cache;
}

/* ---------------------------------------------------------------- tiles (16x16) */
const BRICK = [ // from assets/brick.svg
  'abbbbbbbbbbbbbba',
  'abccccccccccccca',
  'abccccccccccccca',
  'abccccccccccccca',
  'abccccccccccccca',
  'abccccccccccccca',
  'adddddddddddddda',
  'aaaaaaaaaaaaaaaa',
  'bbbbbbbbabbbbbbb',
  'cccccccdabcccccc',
  'cccccccdabcccccc',
  'cccccccdabcccccc',
  'cccccccdabcccccc',
  'cccccccdabcccccc',
  'ddddddddaddddddd',
  'aaaaaaaaaaaaaaaa',
];
const BRICK_PAL = { a: '#9C1458', b: '#FF8CC0', c: '#FF4F9A', d: '#E0357F', W: '#FFF6FB', w: '#FFFFFF', i: '#FFA6D2', s: '#E3B8EA', y: '#FFD84D', t: '#7CF2C4', v: '#B79CFF' };
const FROSTING = [ // from assets/frosting.svg (+ sprinkles)
  'WWWWWWWWWWWWWWWW',
  'WWWyWWWWWWWWtWWW',
  'WwwWWWWWWWwwWWvW',
  'WWWWWWtWWWWWWWWW',
  'iWWWiiWWWWWiWWWi',
  '.iWi..iWWi..iWi.',
  '..i....ii....i..',
];
const ENGRAVE = ['..d..dd..', '.d...d.d.', 'd...d...d', '.d.d...d.', '..dd..d..']; // tiny "</>"

function tileCanvas(draw) { const c = document.createElement('canvas'); c.width = 16; c.height = 16; draw(c.getContext('2d')); return c; }
const paintRows = (x, rows, pal, ox = 0, oy = 0) => rows.forEach((r, j) => [...r].forEach((ch, i) => { if (ch !== '.' && pal[ch]) { x.fillStyle = pal[ch]; x.fillRect(ox + i, oy + j, 1, 1); } }));

let tilesCache = null;
/** Ground / platform / block tiles. */
export function getTiles() {
  if (tilesCache) return tilesCache;
  const brick = tileCanvas((x) => paintRows(x, BRICK, BRICK_PAL));
  const brickCode = tileCanvas((x) => { paintRows(x, BRICK, BRICK_PAL); paintRows(x, ENGRAVE.map((r) => r.slice(0, 7)), BRICK_PAL, 4, 9); });
  const frost = tileCanvas((x) => { paintRows(x, BRICK, BRICK_PAL); x.clearRect(0, 0, 16, 7); paintRows(x, FROSTING, BRICK_PAL); });
  const frostCode = tileCanvas((x) => { x.drawImage(frost, 0, 0); paintRows(x, ENGRAVE.map((r) => r.slice(0, 7)), BRICK_PAL, 4, 9); });
  const rainbow = tileCanvas((x) => {
    const cols = ['#FF4F9A', '#FF9F5A', '#FFD84D', '#7CF2C4', '#7FD1FF', '#B79CFF'];
    x.fillStyle = '#3A1240'; x.fillRect(0, 0, 16, 1); x.fillRect(0, 7, 16, 1);
    cols.forEach((c, i) => { x.fillStyle = c; x.fillRect(0, 1 + i, 16, 1); });
    x.fillStyle = 'rgba(255,255,255,.55)'; x.fillRect(2, 1, 3, 1); x.fillRect(10, 1, 2, 1);
  });
  const KIND = { code: ['#FF4F9A', '#FF8CC0', '#C2185B'], brace: ['#9479EA', '#C9B8FF', '#6B4FD8'], heart: ['#22B585', '#7CF2C4', '#0E7A55'] };
  const S = getSprites();
  const block = (kind) => tileCanvas((x) => {
    const [body, light, dark] = KIND[kind];
    x.fillStyle = '#3A1240'; x.fillRect(0, 0, 16, 16);
    // editor-window title bar with three dots
    x.fillStyle = '#6A3A72'; x.fillRect(1, 1, 14, 3);
    x.fillStyle = '#FF8CC0'; x.fillRect(2, 2, 1, 1); x.fillStyle = '#FFD84D'; x.fillRect(4, 2, 1, 1); x.fillStyle = '#7CF2C4'; x.fillRect(6, 2, 1, 1);
    x.fillStyle = body; x.fillRect(1, 4, 14, 11);
    x.fillStyle = light; x.fillRect(1, 4, 14, 1); x.fillRect(1, 4, 1, 11);
    x.fillStyle = dark; x.fillRect(1, 14, 14, 1); x.fillRect(14, 5, 1, 10);
    const g = S.glyphs[kind], gi = S.glyphsInk[kind];
    const gx = Math.floor((16 - g.width) / 2), gy = 4 + Math.floor((10 - g.height) / 2) + (kind === 'heart' ? 0 : 1);
    x.globalAlpha = 0.45; x.drawImage(gi, gx + 1, gy + 1); x.globalAlpha = 1; x.drawImage(g, gx, gy);
  });
  const used = tileCanvas((x) => {
    x.fillStyle = '#8A5E8E'; x.fillRect(0, 0, 16, 16);
    x.fillStyle = '#B9A3C0'; x.fillRect(1, 1, 14, 3);
    x.fillStyle = '#E7D3EC'; x.fillRect(1, 4, 14, 11);
    x.fillStyle = '#F6ECF8'; x.fillRect(1, 4, 14, 1); x.fillRect(1, 4, 1, 11);
    x.fillStyle = '#C8AFCF'; x.fillRect(1, 14, 14, 1); x.fillRect(14, 5, 1, 10);
    // "//" — commented out
    x.fillStyle = '#B9A3C0';
    for (let i = 0; i < 5; i++) { x.fillRect(5 + Math.floor(i / 2) + 0, 11 - i, 1, 1); x.fillRect(9 + Math.floor(i / 2), 11 - i, 1, 1); }
  });
  tilesCache = { brick, brickCode, frost, frostCode, rainbow, block: { code: block('code'), brace: block('brace'), heart: block('heart') }, used };
  return tilesCache;
}
