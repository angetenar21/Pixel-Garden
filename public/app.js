/* ═══════════════════════════════════════════════════════════════════════════
   Pixel Garden V2 — Frontend Application
   Canvas-based garden with pixel-art tiles, WebSocket, exploration, growth
   ═══════════════════════════════════════════════════════════════════════════ */

(() => {
  'use strict';

  const { TERRAIN, getTerrainAt, getTerrainInfo, generateTerrain } = window.TerrainSystem;
  const { getGrowthEmoji, getPlantsForCategory } = window.PlantCatalog;
  const { TILE, drawTileAt, drawUsernameLabel } = window.TileRenderer;

  // ── Config ──────────────────────────────────────────────────────────────
  const GRID_SIZE = 100;
  const CELL_SIZE = TILE;           // 32px per cell (from tile renderer)
  const MIN_ZOOM = 0.2;
  const MAX_ZOOM = 4;
  const ZOOM_STEP = 0.15;
  const GROWTH_TICK = 2000;

  // ── State ───────────────────────────────────────────────────────────────
  const flowers = new Map();
  let zoom = 0.6;   // start zoomed out more to see the bigger tiles
  let panX = 0, panY = 0;
  let isDragging = false;
  let dragStartX = 0, dragStartY = 0;
  let dragStartPanX = 0, dragStartPanY = 0;
  let dragMoved = false;
  let ws = null;
  let wsReconnectDelay = 1000;

  // ── DOM ─────────────────────────────────────────────────────────────────
  const canvas = document.getElementById('garden-canvas');
  const ctx = canvas.getContext('2d');
  const viewport = document.getElementById('garden-viewport');
  const wrapper = document.getElementById('garden-wrapper');
  const coordsDisplay = document.getElementById('coords-display');
  const terrainLabelEl = document.getElementById('terrain-label');
  const modalOverlay = document.getElementById('modal-overlay');
  const modalCoords = document.getElementById('modal-coords');
  const flowerOptions = document.getElementById('flower-options');
  const inputMessage = document.getElementById('input-message');
  const inputAuthor = document.getElementById('input-author');
  const charCurrent = document.getElementById('char-current');
  const btnCancel = document.getElementById('btn-cancel');
  const btnPlant = document.getElementById('btn-plant');
  const modalError = document.getElementById('modal-error');
  const modalTerrainIcon = document.getElementById('modal-terrain-icon');
  const modalTerrainName = document.getElementById('modal-terrain-name');
  const flowerPopup = document.getElementById('flower-popup');
  const popupType = document.getElementById('popup-type');
  const popupMessage = document.getElementById('popup-message');
  const popupAuthor = document.getElementById('popup-author');
  const popupCountry = document.getElementById('popup-country');
  const popupTime = document.getElementById('popup-time');
  const statFlowers = document.getElementById('stat-flowers');
  const statPercent = document.getElementById('stat-percent');
  const wsStatus = document.getElementById('ws-status');
  const wsLabel = document.getElementById('ws-label');
  const btnZoomIn = document.getElementById('btn-zoom-in');
  const btnZoomOut = document.getElementById('btn-zoom-out');
  const btnResetView = document.getElementById('btn-reset-view');
  const btnRandom = document.getElementById('btn-random');
  const btnSidebarToggle = document.getElementById('btn-sidebar-toggle');
  const sidebar = document.getElementById('sidebar');
  const sidebarList = document.getElementById('sidebar-list');
  const btnSidebarClose = document.getElementById('btn-sidebar-close');
  const cooldownOverlay = document.getElementById('cooldown-overlay');
  const cooldownText = document.getElementById('cooldown-text');
  const toast = document.getElementById('toast');
  const toastMessage = document.getElementById('toast-message');

  let plantingCell = null;
  let selectedFlower = '🌸';
  let plantingCategory = 'land';

  // ── Canvas Setup ────────────────────────────────────────────────────────
  const CANVAS_PX = GRID_SIZE * CELL_SIZE; // 100 * 32 = 3200

  function initCanvas() {
    canvas.width = CANVAS_PX;
    canvas.height = CANVAS_PX;
    ctx.imageSmoothingEnabled = false;
    generateTerrain();
    centerView();
    render();
  }

  function centerView() {
    const rect = wrapper.getBoundingClientRect();
    panX = (rect.width - CANVAS_PX * zoom) / 2;
    panY = (rect.height - CANVAS_PX * zoom) / 2;
  }

  // ── Rendering ───────────────────────────────────────────────────────────
  let renderQueued = false;
  function queueRender() {
    if (!renderQueued) {
      renderQueued = true;
      requestAnimationFrame(() => { renderQueued = false; render(); });
    }
  }

  function render() {
    viewport.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
    ctx.clearRect(0, 0, CANVAS_PX, CANVAS_PX);
    ctx.imageSmoothingEnabled = false;

    const rect = wrapper.getBoundingClientRect();
    const vl = Math.max(0, Math.floor(-panX / (CELL_SIZE * zoom)));
    const vt = Math.max(0, Math.floor(-panY / (CELL_SIZE * zoom)));
    const vr = Math.min(GRID_SIZE, Math.ceil((rect.width - panX) / (CELL_SIZE * zoom)));
    const vb = Math.min(GRID_SIZE, Math.ceil((rect.height - panY) / (CELL_SIZE * zoom)));

    const now = Date.now();

    // ── Pass 1: Draw terrain tiles ──
    for (let y = vt; y < vb; y++) {
      for (let x = vl; x < vr; x++) {
        const px = x * CELL_SIZE;
        const py = y * CELL_SIZE;
        const terrain = getTerrainAt(x, y);

        // Draw pixel-art tile
        drawTileAt(ctx, terrain, x, y, px, py, now);
      }
    }

    // ── Pass 2: Draw flowers + username labels (on top of terrain) ──
    for (let y = vt; y < vb; y++) {
      for (let x = vl; x < vr; x++) {
        const px = x * CELL_SIZE;
        const py = y * CELL_SIZE;
        const key = `${x},${y}`;
        const flower = flowers.get(key);

        if (flower) {
          // Growth animation
          const growEmoji = getGrowthEmoji(flower, now);
          const displayEmoji = growEmoji || flower.type;

          // Draw emoji
          const fontSize = CELL_SIZE - 6;
          ctx.font = `${fontSize}px serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(displayEmoji, px + CELL_SIZE / 2, py + CELL_SIZE / 2 + 1);

          // Draw username label below the flower
          drawUsernameLabel(ctx, flower.author, px, py, CELL_SIZE);
        }
      }
    }
  }

  // Growth animation timer
  setInterval(queueRender, GROWTH_TICK);

  // ── Pan & Zoom ──────────────────────────────────────────────────────────
  wrapper.addEventListener('mousedown', (e) => {
    if (e.target.closest('.btn-pixel') || e.target.closest('.cooldown-overlay')) return;
    isDragging = true;
    dragMoved = false;
    dragStartX = e.clientX; dragStartY = e.clientY;
    dragStartPanX = panX; dragStartPanY = panY;
  });

  window.addEventListener('mousemove', (e) => {
    if (!isDragging) return;
    const dx = e.clientX - dragStartX;
    const dy = e.clientY - dragStartY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragMoved = true;
    panX = dragStartPanX + dx;
    panY = dragStartPanY + dy;
    queueRender();
  });

  window.addEventListener('mouseup', () => { isDragging = false; });

  wrapper.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = wrapper.getBoundingClientRect();
    const mx = e.clientX - rect.left, my = e.clientY - rect.top;
    const oldZoom = zoom;
    zoom = e.deltaY < 0
      ? Math.min(MAX_ZOOM, zoom * (1 + ZOOM_STEP))
      : Math.max(MIN_ZOOM, zoom * (1 - ZOOM_STEP));
    panX = mx - (mx - panX) * (zoom / oldZoom);
    panY = my - (my - panY) * (zoom / oldZoom);
    queueRender();
  }, { passive: false });

  // Touch support
  let touchStartDist = 0, touchStartZoom = 1;
  let lastTouchX = 0, lastTouchY = 0;

  wrapper.addEventListener('touchstart', (e) => {
    if (e.touches.length === 1) {
      isDragging = true; dragMoved = false;
      dragStartX = e.touches[0].clientX; dragStartY = e.touches[0].clientY;
      dragStartPanX = panX; dragStartPanY = panY;
      lastTouchX = e.touches[0].clientX; lastTouchY = e.touches[0].clientY;
    } else if (e.touches.length === 2) {
      isDragging = false;
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      touchStartDist = Math.sqrt(dx * dx + dy * dy);
      touchStartZoom = zoom;
    }
  }, { passive: true });

  wrapper.addEventListener('touchmove', (e) => {
    e.preventDefault();
    if (e.touches.length === 1 && isDragging) {
      const dx = e.touches[0].clientX - dragStartX;
      const dy = e.touches[0].clientY - dragStartY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragMoved = true;
      panX = dragStartPanX + dx; panY = dragStartPanY + dy;
      lastTouchX = e.touches[0].clientX; lastTouchY = e.touches[0].clientY;
      queueRender();
    } else if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, touchStartZoom * Math.sqrt(dx*dx+dy*dy) / touchStartDist));
      queueRender();
    }
  }, { passive: false });

  wrapper.addEventListener('touchend', (e) => {
    if (e.touches.length === 0) {
      if (!dragMoved && isDragging) handleCanvasClick(lastTouchX, lastTouchY);
      isDragging = false;
    }
  }, { passive: true });

  function zoomAt(factor) {
    const rect = wrapper.getBoundingClientRect();
    const cx = rect.width / 2, cy = rect.height / 2;
    const old = zoom;
    zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom * factor));
    panX = cx - (cx - panX) * (zoom / old);
    panY = cy - (cy - panY) * (zoom / old);
    queueRender();
  }
  btnZoomIn.addEventListener('click', () => zoomAt(1.3));
  btnZoomOut.addEventListener('click', () => zoomAt(0.7));
  btnResetView.addEventListener('click', () => { zoom = 0.6; centerView(); queueRender(); });

  // ── Cell Lookup ─────────────────────────────────────────────────────────
  function getCellFromClient(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const sx = canvas.width / rect.width, sy = canvas.height / rect.height;
    const cx = (clientX - rect.left) * sx, cy = (clientY - rect.top) * sy;
    return { x: Math.floor(cx / CELL_SIZE), y: Math.floor(cy / CELL_SIZE) };
  }

  canvas.addEventListener('click', (e) => {
    if (dragMoved) return;
    handleCanvasClick(e.clientX, e.clientY);
  });

  function handleCanvasClick(clientX, clientY) {
    hidePopup();
    const { x, y } = getCellFromClient(clientX, clientY);
    if (x < 0 || x >= GRID_SIZE || y < 0 || y >= GRID_SIZE) return;

    const key = `${x},${y}`;
    const flower = flowers.get(key);

    if (flower) {
      showPopup(flower, clientX, clientY);
      return;
    }

    const terrain = getTerrainAt(x, y);
    const info = getTerrainInfo(terrain);

    if (!info.plantable) {
      showToast(`Can't plant on ${info.name}! ${info.symbol}`);
      return;
    }

    openPlantModal(x, y, info);
  }

  // ── Mouse hover ─────────────────────────────────────────────────────────
  canvas.addEventListener('mousemove', (e) => {
    const { x, y } = getCellFromClient(e.clientX, e.clientY);
    if (x >= 0 && x < GRID_SIZE && y >= 0 && y < GRID_SIZE) {
      coordsDisplay.textContent = `( ${x} , ${y} )`;
      const terrain = getTerrainAt(x, y);
      const info = getTerrainInfo(terrain);
      terrainLabelEl.textContent = `${info.symbol} ${info.name}`;

      const key = `${x},${y}`;
      const flower = flowers.get(key);
      if (flower) {
        canvas.style.cursor = 'pointer';
        showPopup(flower, e.clientX, e.clientY);
      } else {
        canvas.style.cursor = info.plantable ? 'crosshair' : 'not-allowed';
        hidePopup();
      }
    } else {
      coordsDisplay.textContent = '( — , — )';
      terrainLabelEl.textContent = '';
      canvas.style.cursor = 'default';
      hidePopup();
    }
  });

  canvas.addEventListener('mouseleave', hidePopup);

  // ── Popup ───────────────────────────────────────────────────────────────
  function showPopup(flower, clientX, clientY) {
    popupType.textContent = flower.type;
    popupMessage.textContent = flower.message;
    popupAuthor.textContent = `— ${flower.author}`;
    popupTime.textContent = timeAgo(flower.created_at);

    if (flower.country_code) {
      const flag = countryFlag(flower.country_code);
      popupCountry.textContent = `${flag} ${flower.country || ''}`;
    } else {
      popupCountry.textContent = '';
    }

    flowerPopup.classList.add('visible');
    const pw = 240, ph = 130;
    let left = clientX + 12, top = clientY - ph / 2;
    if (left + pw > window.innerWidth - 10) left = clientX - pw - 12;
    if (top < 10) top = 10;
    if (top + ph > window.innerHeight - 10) top = window.innerHeight - ph - 10;
    flowerPopup.style.left = `${left}px`;
    flowerPopup.style.top = `${top}px`;
  }

  function hidePopup() { flowerPopup.classList.remove('visible'); }

  function countryFlag(code) {
    if (!code || code.length !== 2) return '';
    return String.fromCodePoint(
      ...[...code.toUpperCase()].map(c => c.charCodeAt(0) + 127397)
    );
  }

  // ── Toast ───────────────────────────────────────────────────────────────
  let toastTimer = null;
  function showToast(msg) {
    toastMessage.textContent = msg;
    toast.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('visible'), 2500);
  }

  // ── Plant Modal ─────────────────────────────────────────────────────────
  function openPlantModal(x, y, terrainInfo) {
    plantingCell = { x, y };
    plantingCategory = terrainInfo.category;
    modalCoords.textContent = `(${x}, ${y})`;
    modalTerrainIcon.textContent = terrainInfo.symbol;
    modalTerrainName.textContent = terrainInfo.name;
    inputMessage.value = '';
    inputAuthor.value = '';
    charCurrent.textContent = '0';
    modalError.textContent = '';
    btnPlant.disabled = false;

    const plants = getPlantsForCategory(plantingCategory);
    flowerOptions.innerHTML = '';
    plants.forEach((plant, i) => {
      const btn = document.createElement('button');
      btn.className = 'flower-option' + (i === 0 ? ' selected' : '');
      btn.dataset.type = plant.emoji;
      btn.innerHTML = `${plant.emoji}<span class="flower-option-name">${plant.name}</span>`;
      flowerOptions.appendChild(btn);
    });
    selectedFlower = plants[0]?.emoji || '🌸';

    modalOverlay.classList.add('active');
    setTimeout(() => inputMessage.focus(), 100);
  }

  function closePlantModal() {
    modalOverlay.classList.remove('active');
    plantingCell = null;
  }

  flowerOptions.addEventListener('click', (e) => {
    const btn = e.target.closest('.flower-option');
    if (!btn) return;
    flowerOptions.querySelectorAll('.flower-option').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    selectedFlower = btn.dataset.type;
  });

  inputMessage.addEventListener('input', () => {
    charCurrent.textContent = inputMessage.value.length;
  });

  btnCancel.addEventListener('click', closePlantModal);
  modalOverlay.addEventListener('click', (e) => { if (e.target === modalOverlay) closePlantModal(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closePlantModal(); hidePopup(); }
  });

  // ── Plant Flower ────────────────────────────────────────────────────────
  btnPlant.addEventListener('click', plantFlower);

  async function plantFlower() {
    if (!plantingCell) return;
    const message = inputMessage.value.trim();
    if (!message) { modalError.textContent = 'Please write a message!'; return; }

    btnPlant.disabled = true;
    modalError.textContent = '';

    try {
      const res = await fetch('/api/flowers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          x: plantingCell.x, y: plantingCell.y,
          type: selectedFlower,
          message,
          author: inputAuthor.value.trim() || 'Anonymous'
        })
      });

      const data = await res.json();

      if (res.status === 429) {
        modalError.textContent = data.error;
        btnPlant.disabled = false;
        showCooldown(data.remaining || 30);
        return;
      }

      if (!res.ok) {
        modalError.textContent = data.error || 'Something went wrong!';
        btnPlant.disabled = false;
        return;
      }

      const flower = data.flower;
      flowers.set(`${flower.x},${flower.y}`, flower);
      updateStats();
      closePlantModal();
      queueRender();
      sparkleAt(flower.x, flower.y);
      refreshSidebar();

    } catch (err) {
      console.error('Plant error:', err);
      modalError.textContent = 'Network error — please try again.';
      btnPlant.disabled = false;
    }
  }

  // ── Cooldown ────────────────────────────────────────────────────────────
  let cooldownTimer = null;
  function showCooldown(seconds) {
    let remaining = seconds;
    cooldownOverlay.classList.add('visible');
    cooldownText.textContent = `⏳ Wait ${remaining}s`;
    clearInterval(cooldownTimer);
    cooldownTimer = setInterval(() => {
      remaining--;
      if (remaining <= 0) {
        clearInterval(cooldownTimer);
        cooldownOverlay.classList.remove('visible');
      } else {
        cooldownText.textContent = `⏳ Wait ${remaining}s`;
      }
    }, 1000);
  }

  // ── Sparkle ─────────────────────────────────────────────────────────────
  function sparkleAt(cellX, cellY) {
    const particles = [];
    const cx = cellX * CELL_SIZE + CELL_SIZE / 2;
    const cy = cellY * CELL_SIZE + CELL_SIZE / 2;
    for (let i = 0; i < 12; i++) {
      const angle = (Math.PI * 2 * i) / 12;
      particles.push({
        x: cx, y: cy,
        vx: Math.cos(angle) * 2.5,
        vy: Math.sin(angle) * 2.5,
        life: 1,
        color: ['#ffd54f', '#f48fb1', '#81c784', '#ff8a65', '#64b5f6', '#fff'][i % 6]
      });
    }
    function anim() {
      let alive = false;
      for (const p of particles) {
        if (p.life <= 0) continue;
        alive = true;
        p.x += p.vx; p.y += p.vy; p.life -= 0.02;
        ctx.fillStyle = p.color;
        ctx.globalAlpha = p.life;
        ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
      }
      ctx.globalAlpha = 1;
      if (alive) requestAnimationFrame(anim);
    }
    requestAnimationFrame(anim);
  }

  // ── WebSocket ───────────────────────────────────────────────────────────
  function connectWS() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${location.host}`);

    ws.onopen = () => {
      wsStatus.classList.add('connected');
      wsLabel.textContent = 'live';
      wsReconnectDelay = 1000;
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === 'flower_planted') {
          const f = data.flower;
          const key = `${f.x},${f.y}`;
          if (!flowers.has(key)) {
            flowers.set(key, f);
            updateStats();
            queueRender();
            sparkleAt(f.x, f.y);
            addToSidebar(f);
          }
        }
      } catch (e) {
        console.error('WS message error:', e);
      }
    };

    ws.onclose = () => {
      wsStatus.classList.remove('connected');
      wsLabel.textContent = 'reconnecting';
      setTimeout(() => {
        wsReconnectDelay = Math.min(wsReconnectDelay * 1.5, 15000);
        connectWS();
      }, wsReconnectDelay);
    };

    ws.onerror = () => { ws.close(); };
  }

  // ── Sidebar ─────────────────────────────────────────────────────────────
  btnSidebarToggle.addEventListener('click', () => sidebar.classList.toggle('open'));
  btnSidebarClose.addEventListener('click', () => sidebar.classList.remove('open'));

  async function refreshSidebar() {
    try {
      const res = await fetch('/api/flowers/latest');
      const data = await res.json();
      sidebarList.innerHTML = '';
      (data.flowers || []).forEach(f => addToSidebar(f, false));
    } catch (e) {
      console.error('Sidebar refresh error:', e);
    }
  }

  function addToSidebar(flower, prepend = true) {
    const el = document.createElement('div');
    el.className = 'sidebar-item';
    el.dataset.x = flower.x;
    el.dataset.y = flower.y;

    const flag = flower.country_code ? countryFlag(flower.country_code) : '';
    el.innerHTML = `
      <span class="sidebar-item-emoji">${flower.type}</span>
      <div class="sidebar-item-content">
        <div class="sidebar-item-message">${escapeHtml(flower.message)}</div>
        <div class="sidebar-item-meta">
          <span>${flower.author}</span>
          <span>${flag}</span>
          <span>${timeAgo(flower.created_at)}</span>
        </div>
      </div>
    `;

    el.addEventListener('click', () => flyToCell(flower.x, flower.y));

    if (prepend) {
      sidebarList.prepend(el);
      while (sidebarList.children.length > 20) sidebarList.lastElementChild.remove();
    } else {
      sidebarList.appendChild(el);
    }
  }

  // ── Random Flower ───────────────────────────────────────────────────────
  btnRandom.addEventListener('click', async () => {
    try {
      const res = await fetch('/api/flowers/random');
      const data = await res.json();
      if (data.flower) {
        flyToCell(data.flower.x, data.flower.y, () => {
          const rect = canvas.getBoundingClientRect();
          const cellScreenX = rect.left + (data.flower.x * CELL_SIZE + CELL_SIZE / 2) / (canvas.width / rect.width);
          const cellScreenY = rect.top + (data.flower.y * CELL_SIZE + CELL_SIZE / 2) / (canvas.height / rect.height);
          showPopup(data.flower, cellScreenX, cellScreenY);
        });
      } else {
        showToast('No flowers planted yet! Be the first 🌱');
      }
    } catch (e) {
      console.error('Random flower error:', e);
    }
  });

  // ── Camera Fly-To ───────────────────────────────────────────────────────
  function flyToCell(cx, cy, onDone) {
    const rect = wrapper.getBoundingClientRect();
    const targetPanX = rect.width / 2 - (cx * CELL_SIZE + CELL_SIZE / 2) * zoom;
    const targetPanY = rect.height / 2 - (cy * CELL_SIZE + CELL_SIZE / 2) * zoom;
    const startPanX = panX, startPanY = panY;
    const duration = 500;
    const start = performance.now();

    function step(now) {
      const t = Math.min(1, (now - start) / duration);
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      panX = startPanX + (targetPanX - startPanX) * ease;
      panY = startPanY + (targetPanY - startPanY) * ease;
      queueRender();
      if (t < 1) requestAnimationFrame(step);
      else if (onDone) onDone();
    }
    requestAnimationFrame(step);
  }

  // ── Stats ───────────────────────────────────────────────────────────────
  function updateStats() {
    statFlowers.textContent = flowers.size;
    statPercent.textContent = ((flowers.size / (GRID_SIZE * GRID_SIZE)) * 100).toFixed(2);
  }

  // ── Utilities ───────────────────────────────────────────────────────────
  function timeAgo(dateStr) {
    const date = new Date(dateStr + 'Z');
    const diff = Math.floor((Date.now() - date) / 1000);
    if (diff < 60) return 'just now';
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    if (diff < 604800) return `${Math.floor(diff / 86400)}d ago`;
    return date.toLocaleDateString();
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  window.addEventListener('resize', queueRender);

  // ── Init ────────────────────────────────────────────────────────────────
  async function init() {
    initCanvas();

    try {
      const res = await fetch('/api/flowers');
      const data = await res.json();
      for (const f of (data.flowers || [])) {
        flowers.set(`${f.x},${f.y}`, f);
      }
    } catch (e) {
      console.error('Initial load error:', e);
    }

    updateStats();
    queueRender();
    connectWS();
    refreshSidebar();
  }

  init();
})();
