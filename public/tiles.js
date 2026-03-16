/* ═══════════════════════════════════════════════════════════════════════════
   Pixel Garden — Pixel-Art Tile Renderer
   Pre-renders RPG-style tile sprites to offscreen canvases for performance
   Inspired by Pokémon GBA/DS overworld style
   ═══════════════════════════════════════════════════════════════════════════ */

(() => {
  'use strict';

  const TILE = 32; // tile size in pixels (larger = more detail)

  // ── RPG Color Palette (bright, warm Pokémon style) ─────────────────────
  const PAL = {
    // Grass
    grassA:     '#6abf4b',   // light grass base
    grassB:     '#5aa83f',   // darker grass variation
    grassTuft:  '#4a9030',   // grass tuft marks
    grassHighlight: '#7cd860',
    grassDot:   '#3d8025',   // Pokémon short-grass dot pattern
    // Trees
    canopyDark: '#2d7a1e',
    canopyMid:  '#48a830',
    canopyLight:'#5cc040',
    canopyEdge: '#1e6010',
    trunk:      '#8b5e3c',
    trunkDark:  '#6b4228',
    trunkShadow:'#4a2e18',
    // Water
    waterDeepA: '#1a5fa8',
    waterDeepB: '#2070b8',
    waterA:     '#2890d8',
    waterB:     '#38a8f0',
    waterShine: '#78d8ff',
    waterEdge:  '#1050a0',
    waterFoam:  '#c0e8ff',
    // Sand
    sandA:      '#e8d488',
    sandB:      '#dcc478',
    sandDot:    '#c4a858',
    sandShadow: '#b89040',
    // Soil / Dirt (replaces concrete stone on grassland)
    soilA:      '#8b5e3c',   // warm brown
    soilB:      '#7a5030',   // darker brown
    soilDark:   '#5e3820',   // shadow edges
    soilLight:  '#a07048',   // dry highlight
    soilCrack:  '#6a4228',   // crack lines
    soilPebble: '#9a7850',   // small pebbles
    // Rock (mountain outcrops only)
    rockA:      '#7a7060',
    rockB:      '#6a6050',
    rockLine:   '#5a5040',
    rockLight:  '#8a8070',
    // Fence / Path
    fenceBrown: '#a0704a',
    fenceDark:  '#785030',
  };

  // ── Offscreen tile cache ───────────────────────────────────────────────
  const tileCache = {};

  function createTile(key, drawFn) {
    const c = document.createElement('canvas');
    c.width = TILE;
    c.height = TILE;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    drawFn(g, TILE);
    tileCache[key] = c;
    return c;
  }

  function getTile(key) {
    return tileCache[key] || null;
  }

  // ── Water animation cache ──────────────────────────────────────────────
  // Water tiles are animated but we only need to redraw them every ~150ms.
  // We bucket time into 150ms intervals and cache one offscreen canvas per
  // water tile per bucket. This avoids creating a new canvas every frame.
  const WATER_INTERVAL = 150; // ms between water redraws
  const waterCache = {}; // key -> { bucket, canvas }

  function getWaterTile(terrain, x, y, time) {
    const bucket = Math.floor(time / WATER_INTERVAL);
    const key = `w_${terrain}_${x}_${y}`;
    const cached = waterCache[key];
    if (cached && cached.bucket === bucket) return cached.canvas;

    // Create or reuse the offscreen canvas
    const c = (cached && cached.canvas) || document.createElement('canvas');
    c.width = TILE;
    c.height = TILE;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    drawWaterTile(g, TILE, terrain === 0, x, y, bucket * WATER_INTERVAL);
    waterCache[key] = { bucket, canvas: c };
    return c;
  }

  // ── Seeded random for consistent per-cell variation ────────────────────
  function cellRng(x, y, offset = 0) {
    let s = (x * 374761393 + y * 668265263 + offset) | 0;
    s = (s ^ (s >> 13)) * 1274126177;
    s = s ^ (s >> 16);
    return (s & 0x7fffffff) / 0x7fffffff;
  }

  // ── Draw Helpers ───────────────────────────────────────────────────────
  function drawPixelRect(g, x, y, w, h, color) {
    g.fillStyle = color;
    g.fillRect(Math.floor(x), Math.floor(y), Math.ceil(w), Math.ceil(h));
  }

  // ── GRASS TILE ─────────────────────────────────────────────────────────
  function drawGrassTile(g, size, variant, x, y) {
    // Base color — Pokémon-style alternating light/dark
    const base = (variant === 0) ? PAL.grassA : PAL.grassB;
    g.fillStyle = base;
    g.fillRect(0, 0, size, size);

    // Pokémon-style 2x2 dot pattern in darker shade (every other 2px block)
    g.fillStyle = PAL.grassDot;
    for (let dy = 0; dy < size; dy += 4) {
      for (let dx = 0; dx < size; dx += 4) {
        // Checkerboard of micro-dots
        g.fillRect(dx + 1, dy + 1, 1, 1);
      }
    }

    // Grass tufts — small L-shaped marks (Pokémon GBA style)
    const rng = cellRng(x, y);
    const numTufts = 1 + Math.floor(rng * 4);
    g.fillStyle = PAL.grassTuft;
    for (let i = 0; i < numTufts; i++) {
      const r = cellRng(x, y, i + 10);
      const r2 = cellRng(x, y, i + 20);
      const tx = 2 + Math.floor(r * (size - 6));
      const ty = 2 + Math.floor(r2 * (size - 6));
      // L-shaped tuft
      g.fillRect(tx, ty, 2, 1);
      g.fillRect(tx, ty - 1, 1, 2);
    }

    // Highlight speckle
    if (rng > 0.6) {
      g.fillStyle = PAL.grassHighlight;
      const hx = Math.floor(cellRng(x, y, 50) * (size - 4)) + 2;
      const hy = Math.floor(cellRng(x, y, 51) * (size - 4)) + 2;
      g.fillRect(hx, hy, 2, 1);
      g.fillRect(hx + 1, hy + 1, 1, 1);
    }
  }

  // ── TREE TILE ──────────────────────────────────────────────────────────
  function drawTreeTile(g, size, x, y) {
    // Base grass under tree
    const grassVar = (x + y) % 2;
    g.fillStyle = grassVar ? PAL.grassA : PAL.grassB;
    g.fillRect(0, 0, size, size);

    const cx = size / 2;
    const rng = cellRng(x, y);
    const treeType = Math.floor(rng * 3); // 0=round, 1=pointed, 2=bushy

    // Shadow
    g.fillStyle = 'rgba(0,0,0,0.15)';
    g.beginPath();
    g.ellipse(cx + 2, size - 4, 10, 4, 0, 0, Math.PI * 2);
    g.fill();

    // Trunk
    drawPixelRect(g, cx - 2, size - 12, 4, 10, PAL.trunk);
    drawPixelRect(g, cx - 2, size - 12, 1, 10, PAL.trunkDark);

    if (treeType === 0) {
      // Round tree (like Pokémon GBA)
      // Canopy - layered circles
      g.fillStyle = PAL.canopyDark;
      g.beginPath();
      g.arc(cx, size - 16, 11, 0, Math.PI * 2);
      g.fill();

      g.fillStyle = PAL.canopyMid;
      g.beginPath();
      g.arc(cx - 1, size - 17, 9, 0, Math.PI * 2);
      g.fill();

      g.fillStyle = PAL.canopyLight;
      g.beginPath();
      g.arc(cx - 2, size - 19, 6, 0, Math.PI * 2);
      g.fill();

      // Highlight dots
      g.fillStyle = PAL.grassHighlight;
      g.fillRect(cx - 5, size - 23, 2, 2);
      g.fillRect(cx - 2, size - 25, 1, 1);
    } else if (treeType === 1) {
      // Pointed tree (evergreen)
      g.fillStyle = PAL.canopyDark;
      // Bottom row
      drawPixelRect(g, cx - 10, size - 14, 20, 4, PAL.canopyDark);
      // Mid row
      drawPixelRect(g, cx - 8, size - 18, 16, 5, PAL.canopyMid);
      // Top row
      drawPixelRect(g, cx - 5, size - 22, 10, 5, PAL.canopyMid);
      // Peak
      drawPixelRect(g, cx - 3, size - 26, 6, 5, PAL.canopyLight);
      drawPixelRect(g, cx - 1, size - 28, 2, 3, PAL.canopyLight);

      // Edge shading
      drawPixelRect(g, cx - 10, size - 14, 2, 4, PAL.canopyEdge);
      drawPixelRect(g, cx - 8, size - 18, 2, 5, PAL.canopyEdge);
    } else {
      // Bushy low tree
      g.fillStyle = PAL.canopyDark;
      g.beginPath();
      g.arc(cx - 4, size - 14, 8, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.arc(cx + 4, size - 14, 8, 0, Math.PI * 2);
      g.fill();

      g.fillStyle = PAL.canopyMid;
      g.beginPath();
      g.arc(cx, size - 16, 9, 0, Math.PI * 2);
      g.fill();

      g.fillStyle = PAL.canopyLight;
      g.beginPath();
      g.arc(cx - 2, size - 18, 5, 0, Math.PI * 2);
      g.fill();

      g.fillStyle = PAL.grassHighlight;
      g.fillRect(cx - 4, size - 22, 2, 1);
    }
  }

  // ── WATER TILE ─────────────────────────────────────────────────────────
  function drawWaterTile(g, size, deep, x, y, time) {
    const base = deep ? PAL.waterDeepA : PAL.waterA;
    const alt = deep ? PAL.waterDeepB : PAL.waterB;

    // Base
    g.fillStyle = base;
    g.fillRect(0, 0, size, size);

    // Wave pattern — horizontal lines that shift with time
    const phase = (time || 0) / 800;
    g.fillStyle = alt;
    for (let row = 0; row < size; row += 4) {
      const offset = Math.sin(phase + row * 0.3 + x * 0.5) * 3;
      g.fillRect(offset, row, size, 2);
    }

    // Shiny spec
    if (!deep) {
      const shine = Math.sin(phase + x * 2 + y * 3) * 0.5 + 0.5;
      if (shine > 0.7) {
        g.fillStyle = PAL.waterShine;
        g.globalAlpha = (shine - 0.7) * 2;
        const sx = 4 + Math.floor(cellRng(x, y, 30) * (size - 8));
        const sy = 4 + Math.floor(cellRng(x, y, 31) * (size - 8));
        g.fillRect(sx, sy, 3, 1);
        g.fillRect(sx + 1, sy + 1, 1, 1);
        g.globalAlpha = 1;
      }
    }

    // Grid edge
    g.fillStyle = deep ? 'rgba(0,0,0,0.08)' : 'rgba(0,0,0,0.04)';
    g.fillRect(0, 0, size, 1);
    g.fillRect(0, 0, 1, size);
  }

  // ── SAND TILE ──────────────────────────────────────────────────────────
  function drawSandTile(g, size, x, y) {
    const base = ((x + y) % 2 === 0) ? PAL.sandA : PAL.sandB;
    g.fillStyle = base;
    g.fillRect(0, 0, size, size);

    // Sand dots
    g.fillStyle = PAL.sandDot;
    const numDots = 3 + Math.floor(cellRng(x, y) * 4);
    for (let i = 0; i < numDots; i++) {
      const dx = Math.floor(cellRng(x, y, i + 10) * (size - 2));
      const dy = Math.floor(cellRng(x, y, i + 20) * (size - 2));
      g.fillRect(dx, dy, 1, 1);
    }

    // Subtle edge
    g.fillStyle = 'rgba(0,0,0,0.04)';
    g.fillRect(0, 0, size, 1);
    g.fillRect(0, 0, 1, size);
  }

  // ── SOIL / DIRT TILE ───────────────────────────────────────────────────
  // Used for "stone" terrain inside grassland — looks like exposed soil/earth
  function drawSoilTile(g, size, x, y) {
    // Alternating warm brown base
    const base = ((x + y) % 2 === 0) ? PAL.soilA : PAL.soilB;
    g.fillStyle = base;
    g.fillRect(0, 0, size, size);

    // Dark edge shading (gives a slightly sunken look)
    g.fillStyle = PAL.soilDark;
    g.fillRect(0, 0, size, 1);
    g.fillRect(0, 0, 1, size);

    // Lighter edge on bottom-right (highlight)
    g.fillStyle = PAL.soilLight;
    g.fillRect(size - 1, 1, 1, size - 1);
    g.fillRect(1, size - 1, size - 2, 1);

    // Soil crack lines
    const rng = cellRng(x, y);
    g.fillStyle = PAL.soilCrack;
    if (rng > 0.3) {
      const cx1 = 4 + Math.floor(cellRng(x, y, 5) * (size - 10));
      const cy1 = 3 + Math.floor(cellRng(x, y, 6) * (size - 8));
      const len = 3 + Math.floor(cellRng(x, y, 7) * 5);
      g.fillRect(cx1, cy1, len, 1);
      g.fillRect(cx1 + 1, cy1 + 1, Math.floor(len / 2), 1);
    }
    if (rng > 0.6) {
      const cx2 = 3 + Math.floor(cellRng(x, y, 15) * (size - 8));
      const cy2 = 4 + Math.floor(cellRng(x, y, 16) * (size - 10));
      g.fillRect(cx2, cy2, 1, 4);
      g.fillRect(cx2 - 1, cy2 + 2, 1, 2);
    }

    // Small pebble dots
    g.fillStyle = PAL.soilPebble;
    const numPebbles = 2 + Math.floor(cellRng(x, y, 30) * 3);
    for (let i = 0; i < numPebbles; i++) {
      const px = 2 + Math.floor(cellRng(x, y, 40 + i) * (size - 4));
      const py = 2 + Math.floor(cellRng(x, y, 50 + i) * (size - 4));
      g.fillRect(px, py, 2, 1);
      g.fillRect(px + 1, py - 1, 1, 1);
    }
  }

  // ── USERNAME LABEL RENDERER ────────────────────────────────────────────
  function drawUsernameLabel(ctx, name, px, py, tileSize) {
    if (!name) return;

    const displayName = name.length > 12 ? name.substring(0, 11) + '…' : name;
    const fontSize = Math.max(7, Math.floor(tileSize * 0.28));

    ctx.font = `bold ${fontSize}px 'Press Start 2P', monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    const textWidth = ctx.measureText(displayName).width;
    const padX = 3, padY = 2;
    const bgW = textWidth + padX * 2;
    const bgH = fontSize + padY * 2;
    const labelX = px + tileSize / 2;
    const labelY = py + tileSize + 1;

    // Background with semi-transparent dark
    ctx.fillStyle = 'rgba(30, 30, 30, 0.75)';
    ctx.fillRect(labelX - bgW / 2, labelY, bgW, bgH);

    // Border (1px)
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.lineWidth = 0.5;
    ctx.strokeRect(labelX - bgW / 2, labelY, bgW, bgH);

    // Text
    ctx.fillStyle = '#ffffff';
    ctx.fillText(displayName, labelX, labelY + padY);
  }

  // ── MASTER TILE DRAW FUNCTION ──────────────────────────────────────────
  // Draws a tile directly onto a context (for animated tiles like water)
  function drawTileAt(ctx, terrain, x, y, px, py, time) {
    const size = TILE;

    switch (terrain) {
      case 3: // GRASS_LIGHT
      case 4: // GRASS_DARK
        {
          const key = `grass_${x}_${y}`;
          let tile = getTile(key);
          if (!tile) {
            tile = createTile(key, (g, s) => drawGrassTile(g, s, (x + y) % 2, x, y));
          }
          ctx.drawImage(tile, px, py);
        }
        break;

      case 6: // TREES
        {
          const key = `tree_${x}_${y}`;
          let tile = getTile(key);
          if (!tile) {
            tile = createTile(key, (g, s) => drawTreeTile(g, s, x, y));
          }
          ctx.drawImage(tile, px, py);
        }
        break;

      case 0: // DEEP_WATER
      case 1: // SHALLOW_WATER
        {
          // Use bucketed cache — no new canvas created per frame
          const tile = getWaterTile(terrain, x, y, time);
          ctx.drawImage(tile, px, py);
        }
        break;

      case 2: // SAND
        {
          const key = `sand_${x}_${y}`;
          let tile = getTile(key);
          if (!tile) {
            tile = createTile(key, (g, s) => drawSandTile(g, s, x, y));
          }
          ctx.drawImage(tile, px, py);
        }
        break;

      case 5: // STONE (rendered as soil/dirt on grassland)
        {
          const key = `soil_${x}_${y}`;
          let tile = getTile(key);
          if (!tile) {
            tile = createTile(key, (g, s) => drawSoilTile(g, s, x, y));
          }
          ctx.drawImage(tile, px, py);
        }
        break;

      default:
        ctx.fillStyle = '#333';
        ctx.fillRect(px, py, size, size);
    }
  }

  // Export
  window.TileRenderer = {
    TILE,
    drawTileAt,
    drawUsernameLabel,
    PAL
  };

})();
