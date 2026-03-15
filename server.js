const express = require('express');
const Database = require('better-sqlite3');
const cors = require('cors');
const path = require('path');
const http = require('http');
const { WebSocketServer } = require('ws');

const app = express();
const PORT = process.env.PORT || 3000;

// ── Middleware ────────────────────────────────────────────────────────────
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ── Database Setup ──────────────────────────────────────────────────────
const db = new Database(path.join(__dirname, 'flowers.db'));
db.pragma('journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS flowers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    x INTEGER NOT NULL,
    y INTEGER NOT NULL,
    type TEXT NOT NULL,
    message TEXT NOT NULL,
    author TEXT NOT NULL DEFAULT 'Anonymous',
    country TEXT DEFAULT '',
    country_code TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(x, y)
  )
`);

// Add country columns if they don't exist (migration for existing DBs)
try { db.exec(`ALTER TABLE flowers ADD COLUMN country TEXT DEFAULT ''`); } catch(e) {}
try { db.exec(`ALTER TABLE flowers ADD COLUMN country_code TEXT DEFAULT ''`); } catch(e) {}

db.exec(`CREATE INDEX IF NOT EXISTS idx_flowers_position ON flowers(x, y)`);
db.exec(`CREATE INDEX IF NOT EXISTS idx_flowers_created ON flowers(created_at)`);

// Prepared statements
const getAllFlowers = db.prepare('SELECT * FROM flowers ORDER BY created_at ASC');
const getFlowersSince = db.prepare('SELECT * FROM flowers WHERE created_at > ? ORDER BY created_at ASC');
const getFlowerAt = db.prepare('SELECT * FROM flowers WHERE x = ? AND y = ?');
const getLatestFlowers = db.prepare('SELECT * FROM flowers ORDER BY created_at DESC LIMIT 20');
const getRandomFlower = db.prepare('SELECT * FROM flowers ORDER BY RANDOM() LIMIT 1');
const insertFlower = db.prepare(`
  INSERT INTO flowers (x, y, type, message, author, country, country_code, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
`);

// ── Terrain (server-side mirror of terrain.js logic) ────────────────────
// Minimal simplex noise for server-side terrain validation
class SimplexNoise {
  constructor(seed = 42) {
    this.grad3 = [
      [1,1,0],[-1,1,0],[1,-1,0],[-1,-1,0],
      [1,0,1],[-1,0,1],[1,0,-1],[-1,0,-1],
      [0,1,1],[0,-1,1],[0,1,-1],[0,-1,-1]
    ];
    this.perm = new Uint8Array(512);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    let s = seed;
    for (let i = 255; i > 0; i--) {
      s = (s * 16807 + 0) % 2147483647;
      const j = s % (i + 1);
      [p[i], p[j]] = [p[j], p[i]];
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
  }
  noise2D(x, y) {
    const F2 = 0.5 * (Math.sqrt(3) - 1);
    const G2 = (3 - Math.sqrt(3)) / 6;
    const s = (x + y) * F2;
    const i = Math.floor(x + s), j = Math.floor(y + s);
    const t = (i + j) * G2;
    const x0 = x - (i - t), y0 = y - (j - t);
    let i1, j1;
    if (x0 > y0) { i1 = 1; j1 = 0; } else { i1 = 0; j1 = 1; }
    const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
    const ii = i & 255, jj = j & 255;
    const gi0 = this.perm[ii + this.perm[jj]] % 12;
    const gi1 = this.perm[ii + i1 + this.perm[jj + j1]] % 12;
    const gi2 = this.perm[ii + 1 + this.perm[jj + 1]] % 12;
    let n0 = 0, n1 = 0, n2 = 0;
    let t0 = 0.5 - x0*x0 - y0*y0;
    if (t0 >= 0) { t0 *= t0; n0 = t0*t0*(this.grad3[gi0][0]*x0+this.grad3[gi0][1]*y0); }
    let t1 = 0.5 - x1*x1 - y1*y1;
    if (t1 >= 0) { t1 *= t1; n1 = t1*t1*(this.grad3[gi1][0]*x1+this.grad3[gi1][1]*y1); }
    let t2 = 0.5 - x2*x2 - y2*y2;
    if (t2 >= 0) { t2 *= t2; n2 = t2*t2*(this.grad3[gi2][0]*x2+this.grad3[gi2][1]*y2); }
    return 70 * (n0 + n1 + n2);
  }
}

const GRID_SIZE = 100;
const MAX_MESSAGE_LENGTH = 140;
const SEED = 12345;
const RATE_LIMIT_MS = 30000; // 30 seconds

// Terrain types matching client
const T = { DEEP_WATER: 0, SHALLOW_WATER: 1, SAND: 2, GRASS_LIGHT: 3, GRASS_DARK: 4, STONE: 5, TREES: 6 };
const TERRAIN_PLANTABLE = { 1: 'water', 2: 'land', 3: 'land', 4: 'land' }; // terrain → category

// Valid plant emojis per category
const LAND_PLANTS = ['🌸','🌻','🌷','🌹','🌺','🌼','💐','🪻','🌿','🍀','🌾','🌵','🍄','🪴','🎋','🎍'];
const WATER_PLANTS = ['🪷','🌊','🐸','🦆','🐟','🪸'];
const ALL_PLANTS = [...LAND_PLANTS, ...WATER_PLANTS];

// Generate server-side terrain map
let serverTerrain = null;
function getServerTerrain() {
  if (serverTerrain) return serverTerrain;
  const noise = new SimplexNoise(SEED);
  const noise2 = new SimplexNoise(SEED + 77);
  const noise3 = new SimplexNoise(SEED + 333);
  serverTerrain = new Uint8Array(GRID_SIZE * GRID_SIZE);

  for (let y = 0; y < GRID_SIZE; y++) {
    for (let x = 0; x < GRID_SIZE; x++) {
      const nx = x / GRID_SIZE, ny = y / GRID_SIZE;
      let elev = 0.6*noise.noise2D(nx*4,ny*4) + 0.3*noise.noise2D(nx*8,ny*8) + 0.1*noise.noise2D(nx*16,ny*16);
      let moist = 0.7*noise2.noise2D(nx*3,ny*3) + 0.3*noise2.noise2D(nx*7,ny*7);
      let detail = noise3.noise2D(nx*12,ny*12);
      let terrain;
      if (elev < -0.25) terrain = T.DEEP_WATER;
      else if (elev < -0.1) terrain = T.SHALLOW_WATER;
      else if (elev < 0.0) terrain = T.SAND;
      else if (elev < 0.45) {
        if (detail > 0.55 && elev > 0.15) terrain = T.TREES;
        else if (detail < -0.6 && elev > 0.1) terrain = T.STONE;
        else terrain = moist > 0 ? T.GRASS_LIGHT : T.GRASS_DARK;
      } else terrain = detail > 0.2 ? T.TREES : T.STONE;
      serverTerrain[y * GRID_SIZE + x] = terrain;
    }
  }
  // Sand borders
  const copy = new Uint8Array(serverTerrain);
  for (let y = 1; y < GRID_SIZE - 1; y++) {
    for (let x = 1; x < GRID_SIZE - 1; x++) {
      const idx = y * GRID_SIZE + x;
      const t = copy[idx];
      if (t === T.GRASS_LIGHT || t === T.GRASS_DARK) {
        const nb = [copy[(y-1)*GRID_SIZE+x],copy[(y+1)*GRID_SIZE+x],copy[y*GRID_SIZE+(x-1)],copy[y*GRID_SIZE+(x+1)]];
        if (nb.some(n => n === T.DEEP_WATER || n === T.SHALLOW_WATER)) serverTerrain[idx] = T.SAND;
      }
    }
  }
  return serverTerrain;
}

function getTerrainAt(x, y) {
  const map = getServerTerrain();
  return map[y * GRID_SIZE + x];
}

// ── Rate Limiter ────────────────────────────────────────────────────────
const rateMap = new Map(); // IP → timestamp

function checkRateLimit(ip) {
  const now = Date.now();
  const last = rateMap.get(ip);
  if (last && now - last < RATE_LIMIT_MS) {
    const remaining = Math.ceil((RATE_LIMIT_MS - (now - last)) / 1000);
    return { allowed: false, remaining };
  }
  return { allowed: true };
}

function recordPlant(ip) {
  rateMap.set(ip, Date.now());
}

// Clean up old entries every 5 min
setInterval(() => {
  const now = Date.now();
  for (const [ip, ts] of rateMap) {
    if (now - ts > RATE_LIMIT_MS * 2) rateMap.delete(ip);
  }
}, 300000);

// ── Country Detection ───────────────────────────────────────────────────
async function detectCountry(ip) {
  // Skip for localhost / private IPs
  if (!ip || ip === '127.0.0.1' || ip === '::1' || ip.startsWith('192.168') || ip.startsWith('10.')) {
    return { country: '', country_code: '' };
  }
  try {
    const res = await fetch(`http://ip-api.com/json/${ip}?fields=country,countryCode`);
    if (res.ok) {
      const data = await res.json();
      return { country: data.country || '', country_code: data.countryCode || '' };
    }
  } catch (e) {
    console.warn('Country detection failed:', e.message);
  }
  return { country: '', country_code: '' };
}

function getClientIP(req) {
  return req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket.remoteAddress || '';
}

// ── API Routes ──────────────────────────────────────────────────────────

app.get('/api/flowers', (req, res) => {
  try {
    const { since } = req.query;
    const flowers = since ? getFlowersSince.all(since) : getAllFlowers.all();
    res.json({ flowers });
  } catch (err) {
    console.error('Error fetching flowers:', err);
    res.status(500).json({ error: 'Failed to fetch flowers' });
  }
});

app.get('/api/flowers/latest', (req, res) => {
  try {
    res.json({ flowers: getLatestFlowers.all() });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch latest flowers' });
  }
});

app.get('/api/flowers/random', (req, res) => {
  try {
    const flower = getRandomFlower.get();
    res.json({ flower: flower || null });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch random flower' });
  }
});

app.post('/api/flowers', async (req, res) => {
  try {
    const { x, y, type, message, author } = req.body;

    // Validation
    if (x == null || y == null || !type || !message) {
      return res.status(400).json({ error: 'Missing required fields: x, y, type, message' });
    }

    const xi = parseInt(x, 10);
    const yi = parseInt(y, 10);

    if (isNaN(xi) || isNaN(yi) || xi < 0 || xi >= GRID_SIZE || yi < 0 || yi >= GRID_SIZE) {
      return res.status(400).json({ error: `Coordinates must be between 0 and ${GRID_SIZE - 1}` });
    }

    // Terrain validation
    const terrain = getTerrainAt(xi, yi);
    const category = TERRAIN_PLANTABLE[terrain];
    if (!category) {
      return res.status(400).json({ error: 'You can\'t plant here! This terrain is not plantable.' });
    }

    // Plant type validation against terrain
    if (category === 'water' && !WATER_PLANTS.includes(type)) {
      return res.status(400).json({ error: 'Only water plants can be placed in water!' });
    }
    if (category === 'land' && !LAND_PLANTS.includes(type)) {
      return res.status(400).json({ error: 'Only land plants can be placed on land!' });
    }

    if (!ALL_PLANTS.includes(type)) {
      return res.status(400).json({ error: 'Invalid plant type.' });
    }

    const trimmedMessage = message.trim();
    if (trimmedMessage.length === 0 || trimmedMessage.length > MAX_MESSAGE_LENGTH) {
      return res.status(400).json({ error: `Message must be 1-${MAX_MESSAGE_LENGTH} characters` });
    }

    const authorName = (author && author.trim()) || 'Anonymous';
    if (authorName.length > 50) {
      return res.status(400).json({ error: 'Author name must be 50 characters or less' });
    }

    // Rate limit
    const ip = getClientIP(req);
    const rate = checkRateLimit(ip);
    if (!rate.allowed) {
      return res.status(429).json({ error: `Too fast! Wait ${rate.remaining}s before planting again.`, remaining: rate.remaining });
    }

    // Check if cell is occupied
    const existing = getFlowerAt.get(xi, yi);
    if (existing) {
      return res.status(409).json({ error: 'This cell already has a flower!', flower: existing });
    }

    // Country detection
    const geo = await detectCountry(ip);

    // Plant the flower
    const result = insertFlower.run(xi, yi, type, trimmedMessage, authorName, geo.country, geo.country_code);
    const flower = db.prepare('SELECT * FROM flowers WHERE id = ?').get(result.lastInsertRowid);

    recordPlant(ip);

    // Broadcast via WebSocket
    broadcastFlower(flower);

    res.status(201).json({ flower });
  } catch (err) {
    console.error('Error planting flower:', err);
    if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'This cell already has a flower!' });
    }
    res.status(500).json({ error: 'Failed to plant flower' });
  }
});

app.get('/api/stats', (req, res) => {
  try {
    const totalFlowers = db.prepare('SELECT COUNT(*) as count FROM flowers').get().count;
    const totalCells = GRID_SIZE * GRID_SIZE;
    res.json({ totalFlowers, totalCells, percentFilled: ((totalFlowers / totalCells) * 100).toFixed(2) });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch stats' });
  }
});

app.get('/{*splat}', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ── HTTP + WebSocket Server ─────────────────────────────────────────────
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
  // Send welcome with stats
  const totalFlowers = db.prepare('SELECT COUNT(*) as count FROM flowers').get().count;
  ws.send(JSON.stringify({
    type: 'welcome',
    stats: { totalFlowers, totalCells: GRID_SIZE * GRID_SIZE }
  }));
});

function broadcastFlower(flower) {
  const msg = JSON.stringify({ type: 'flower_planted', flower });
  wss.clients.forEach(client => {
    if (client.readyState === 1) { // WebSocket.OPEN
      client.send(msg);
    }
  });
}

server.listen(PORT, () => {
  console.log(`🌸 Pixel Garden V2 is blooming on http://localhost:${PORT}`);
});
