(() => {
  'use strict';

  // --- Konfiguration ---
  const COLS = 10;
  const ROWS = 20;
  const HIDDEN_ROWS = 2;
  const TOTAL_ROWS = ROWS + HIDDEN_ROWS;
  const BLOCK_SIZE = 30;

  const LOCK_DELAY_MS = 500;
  const MAX_LOCK_RESETS = 15;
  const LINE_CLEAR_ANIM_MS = 190;
  const DAS_MS = 140;
  const ARR_MS = 38;
  const SOFT_DROP_MS = 40;

  const HIGHSCORE_KEY = 'tetris_browser_highscore_v1';

  // Farben (modernes Neon-Design mit Glanz & Schatten)
  const COLORS = {
    I: { fill: '#22d3ee', light: '#a5f3fc', dark: '#0e7490', glow: 'rgba(34, 211, 238, 0.45)' },
    O: { fill: '#facc15', light: '#fef08a', dark: '#a16207', glow: 'rgba(250, 204, 21, 0.45)' },
    T: { fill: '#c084fc', light: '#e9d5ff', dark: '#7e22ce', glow: 'rgba(192, 132, 252, 0.45)' },
    S: { fill: '#4ade80', light: '#bbf7d0', dark: '#15803d', glow: 'rgba(74, 222, 128, 0.45)' },
    Z: { fill: '#fb7185', light: '#fecdd3', dark: '#be123c', glow: 'rgba(251, 113, 133, 0.45)' },
    J: { fill: '#60a5fa', light: '#bfdbfe', dark: '#1d4ed8', glow: 'rgba(96, 165, 250, 0.45)' },
    L: { fill: '#fb923c', light: '#fed7aa', dark: '#c2410c', glow: 'rgba(251, 146, 60, 0.45)' },
  };

  // SRS Spawn-Formen
  const BASE_SHAPES = {
    I: [
      [0, 0, 0, 0],
      [1, 1, 1, 1],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ],
    O: [
      [1, 1],
      [1, 1],
    ],
    T: [
      [0, 1, 0],
      [1, 1, 1],
      [0, 0, 0],
    ],
    S: [
      [0, 1, 1],
      [1, 1, 0],
      [0, 0, 0],
    ],
    Z: [
      [1, 1, 0],
      [0, 1, 1],
      [0, 0, 0],
    ],
    J: [
      [1, 0, 0],
      [1, 1, 1],
      [0, 0, 0],
    ],
    L: [
      [0, 0, 1],
      [1, 1, 1],
      [0, 0, 0],
    ],
  };

  // SRS Wall-Kick-Tabellen (Canvas-Koordinaten: +x rechts, +y unten)
  const KICKS_JLSTZ = {
    '0>1': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
    '1>2': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
    '2>3': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
    '3>0': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
    '1>0': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
    '2>1': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
    '3>2': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
    '0>3': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
  };

  const KICKS_I = {
    '0>1': [[0, 0], [-2, 0], [1, 0], [-2, 1], [1, -2]],
    '1>2': [[0, 0], [-1, 0], [2, 0], [-1, -2], [2, 1]],
    '2>3': [[0, 0], [2, 0], [-1, 0], [2, -1], [-1, 2]],
    '3>0': [[0, 0], [1, 0], [-2, 0], [1, 2], [-2, -1]],
    '1>0': [[0, 0], [2, 0], [-1, 0], [2, -1], [-1, 2]],
    '2>1': [[0, 0], [1, 0], [-2, 0], [1, 2], [-2, -1]],
    '3>2': [[0, 0], [-2, 0], [1, 0], [-2, 1], [1, -2]],
    '0>3': [[0, 0], [-1, 0], [2, 0], [-1, -2], [2, 1]],
  };

  const PIECE_TYPES = Object.keys(BASE_SHAPES);

  function rotateMatrixCW(matrix) {
    const n = matrix.length;
    const result = Array.from({ length: n }, () => Array(n).fill(0));
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        result[c][n - 1 - r] = matrix[r][c];
      }
    }
    return result;
  }

  // Alle 4 Rotationen vorberechnen
  const SHAPES = {};
  for (const type of PIECE_TYPES) {
    const rots = [BASE_SHAPES[type]];
    for (let i = 1; i < 4; i++) {
      rots.push(rotateMatrixCW(rots[i - 1]));
    }
    SHAPES[type] = rots;
  }

  // --- Web Audio Synthesizer (keine externen Dateien nötig) ---
  class SoundFX {
    constructor() {
      this.ctx = null;
      this.enabled = true;
    }

    ensureContext() {
      if (!this.enabled) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    tone(freq, duration, type = 'triangle', volume = 0.08, endFreq = null, delay = 0) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
      }
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration);
    }

    move() {
      this.tone(240, 0.035, 'sine', 0.04, 280);
    }

    rotate() {
      this.tone(420, 0.055, 'triangle', 0.06, 620);
    }

    drop() {
      this.tone(180, 0.08, 'triangle', 0.09, 70);
    }

    lock() {
      this.tone(150, 0.05, 'sine', 0.05, 110);
    }

    hold() {
      this.tone(330, 0.05, 'sine', 0.05, 440);
    }

    lineClear(count) {
      if (count === 4) {
        // Tetris Fanfare
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((f, i) => this.tone(f, 0.14, 'triangle', 0.09, null, i * 0.055));
      } else {
        const notes = [440, 554.37, 659.25];
        for (let i = 0; i < Math.min(count + 1, notes.length); i++) {
          this.tone(notes[i], 0.1, 'triangle', 0.07, null, i * 0.05);
        }
      }
    }

    levelUp() {
      const notes = [440, 554.37, 659.25, 880];
      notes.forEach((f, i) => this.tone(f, 0.12, 'sine', 0.07, null, i * 0.06));
    }

    gameOver() {
      const notes = [392, 349.23, 311.13, 261.63];
      notes.forEach((f, i) => this.tone(f, 0.18, 'sawtooth', 0.06, null, i * 0.1));
    }
  }

  // --- DOM Elemente ---
  const boardCanvas = document.getElementById('board');
  const ctx = boardCanvas.getContext('2d');
  const nextCanvas = document.getElementById('next-canvas');
  const nextCtx = nextCanvas.getContext('2d');
  const holdCanvas = document.getElementById('hold-canvas');
  const holdCtx = holdCanvas.getContext('2d');

  const scoreEl = document.getElementById('score');
  const highscoreEl = document.getElementById('highscore');
  const levelEl = document.getElementById('level');
  const linesEl = document.getElementById('lines');
  const bannerEl = document.getElementById('banner');

  const overlayEl = document.getElementById('overlay');
  const overlayTitleEl = document.getElementById('overlay-title');
  const overlaySubtitleEl = document.getElementById('overlay-subtitle');
  const overlayStatsEl = document.getElementById('overlay-stats');
  const finalScoreEl = document.getElementById('final-score');
  const finalLinesEl = document.getElementById('final-lines');
  const finalLevelEl = document.getElementById('final-level');

  const btnStart = document.getElementById('btn-start');
  const btnPause = document.getElementById('btn-pause');
  const btnRestart = document.getElementById('btn-restart');
  const btnSound = document.getElementById('btn-sound');
  const soundIcon = document.getElementById('sound-icon');

  // --- Spielzustand ---
  const sound = new SoundFX();

  let board = [];
  let bag = [];
  let nextQueue = [];
  let current = null;
  let holdType = null;
  let canHold = true;

  let score = 0;
  let highscore = loadHighscore();
  let lines = 0;
  let level = 1;
  let combo = -1;

  // 'idle' | 'playing' | 'paused' | 'gameover'
  let state = 'idle';

  // Timing
  let lastTime = 0;
  let dropAccumulator = 0;
  let lockTimer = 0;
  let lockResets = 0;
  let isGrounded = false;

  // Zeilen-Lösch-Animation & Partikel
  let clearingRows = [];
  let clearTimer = 0;
  let particles = [];
  let bannerTimeout = null;

  // Flüssige Tastatur-Wiederholung (DAS / ARR)
  const inputState = {
    left: { held: false, elapsed: 0, repeatElapsed: 0 },
    right: { held: false, elapsed: 0, repeatElapsed: 0 },
    down: { held: false, elapsed: 0 },
  };

  function loadHighscore() {
    try {
      const saved = localStorage.getItem(HIGHSCORE_KEY);
      return saved ? Math.max(0, parseInt(saved, 10) || 0) : 0;
    } catch {
      return 0;
    }
  }

  function saveHighscore(val) {
    try {
      localStorage.setItem(HIGHSCORE_KEY, String(val));
    } catch {
      // ignorieren, falls Storage blockiert ist
    }
  }

  function createEmptyBoard() {
    return Array.from({ length: TOTAL_ROWS }, () => Array(COLS).fill(null));
  }

  function refillBag() {
    const fresh = [...PIECE_TYPES];
    for (let i = fresh.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [fresh[i], fresh[j]] = [fresh[j], fresh[i]];
    }
    bag.push(...fresh);
  }

  function pullFromBag() {
    if (bag.length < 7) refillBag();
    return bag.shift();
  }

  function ensureNextQueue() {
    while (nextQueue.length < 4) {
      nextQueue.push(pullFromBag());
    }
  }

  function getGravityIntervalMs() {
    // Klassisch beschleunigende Fallkurve (ms pro Zeile)
    const speed = Math.pow(0.8 - (level - 1) * 0.007, level - 1) * 1000;
    return Math.max(45, speed);
  }

  function createPiece(type) {
    const matrix = SHAPES[type][0];
    const x = Math.floor((COLS - matrix[0].length) / 2);
    const y = type === 'I' ? HIDDEN_ROWS - 1 : HIDDEN_ROWS;
    return { type, rotation: 0, matrix, x, y };
  }

  function collides(piece, offsetX = 0, offsetY = 0, testMatrix = piece.matrix) {
    for (let r = 0; r < testMatrix.length; r++) {
      for (let c = 0; c < testMatrix[r].length; c++) {
        if (!testMatrix[r][c]) continue;
        const nx = piece.x + c + offsetX;
        const ny = piece.y + r + offsetY;
        if (nx < 0 || nx >= COLS || ny >= TOTAL_ROWS) return true;
        if (ny >= 0 && board[ny][nx] !== null) return true;
      }
    }
    return false;
  }

  function spawnPiece(type = null) {
    ensureNextQueue();
    const chosen = type || nextQueue.shift();
    ensureNextQueue();
    current = createPiece(chosen);
    dropAccumulator = 0;
    lockTimer = 0;
    lockResets = 0;
    isGrounded = collides(current, 0, 1);

    // Wenn der neue Stein direkt kollidiert -> Game Over
    if (collides(current, 0, 0)) {
      // Versuche eine Zeile höher zu spawnen (für sehr volle Boards)
      current.y -= 1;
      if (collides(current, 0, 0)) {
        triggerGameOver();
        return;
      }
    }
    drawNext();
  }

  function movePiece(dx, dy, fromPlayer = false) {
    if (!current || state !== 'playing' || clearingRows.length > 0) return false;
    if (!collides(current, dx, dy)) {
      current.x += dx;
      current.y += dy;
      if (dy > 0) {
        dropAccumulator = 0;
      }
      updateGroundState(dx !== 0);
      if (fromPlayer && dx !== 0) {
        sound.move();
      }
      return true;
    }
    return false;
  }

  function rotatePiece(dir = 1) {
    if (!current || state !== 'playing' || clearingRows.length > 0) return false;
    if (current.type === 'O') {
      sound.rotate();
      return true;
    }

    const from = current.rotation;
    const to = (from + dir + 4) % 4;
    const nextMatrix = SHAPES[current.type][to];
    const kickTable = current.type === 'I' ? KICKS_I : KICKS_JLSTZ;
    const kicks = kickTable[`${from}>${to}`] || [[0, 0]];

    for (const [kx, ky] of kicks) {
      if (!collides(current, kx, ky, nextMatrix)) {
        current.x += kx;
        current.y += ky;
        current.rotation = to;
        current.matrix = nextMatrix;
        updateGroundState(true);
        sound.rotate();
        return true;
      }
    }
    return false;
  }

  function updateGroundState(resetLockIfAllowed) {
    if (!current) return;
    const nowGrounded = collides(current, 0, 1);
    if (nowGrounded) {
      if (!isGrounded) {
        isGrounded = true;
        lockTimer = 0;
      } else if (resetLockIfAllowed && lockResets < MAX_LOCK_RESETS) {
        lockTimer = 0;
        lockResets++;
      }
    } else {
      isGrounded = false;
      lockTimer = 0;
    }
  }

  function getGhostY() {
    if (!current) return 0;
    let gy = current.y;
    while (!collides(current, 0, gy - current.y + 1)) {
      gy++;
    }
    return gy;
  }

  function hardDrop() {
    if (!current || state !== 'playing' || clearingRows.length > 0) return;
    let dropped = 0;
    while (!collides(current, 0, 1)) {
      current.y++;
      dropped++;
    }
    if (dropped > 0) {
      addScore(dropped * 2);
    }
    sound.drop();
    lockCurrentPiece();
  }

  function holdPiece() {
    if (!current || !canHold || state !== 'playing' || clearingRows.length > 0) return;
    canHold = false;
    sound.hold();
    const prevType = current.type;
    if (holdType === null) {
      holdType = prevType;
      spawnPiece();
    } else {
      const swap = holdType;
      holdType = prevType;
      spawnPiece(swap);
    }
    drawHold();
  }

  function lockCurrentPiece() {
    if (!current) return;
    const { matrix, x, y, type } = current;
    let lockedAboveVisible = true;

    for (let r = 0; r < matrix.length; r++) {
      for (let c = 0; c < matrix[r].length; c++) {
        if (!matrix[r][c]) continue;
        const br = y + r;
        const bc = x + c;
        if (br >= HIDDEN_ROWS) lockedAboveVisible = false;
        if (br >= 0 && br < TOTAL_ROWS && bc >= 0 && bc < COLS) {
          board[br][bc] = type;
        }
      }
    }

    if (lockedAboveVisible) {
      triggerGameOver();
      return;
    }

    canHold = true;
    drawHold();
    current = null;

    // Vollständige Zeilen suchen
    const full = [];
    for (let r = 0; r < TOTAL_ROWS; r++) {
      if (board[r].every((cell) => cell !== null)) {
        full.push(r);
      }
    }

    if (full.length > 0) {
      clearingRows = full;
      clearTimer = LINE_CLEAR_ANIM_MS;
      spawnClearParticles(full);
      sound.lineClear(full.length);
    } else {
      combo = -1;
      sound.lock();
      spawnPiece();
    }
  }

  function finishLineClear() {
    const clearedCount = clearingRows.length;
    // Zeilen entfernen (von unten nach oben oder über Filter)
    const clearedSet = new Set(clearingRows);
    const remaining = board.filter((_, idx) => !clearedSet.has(idx));
    while (remaining.length < TOTAL_ROWS) {
      remaining.unshift(Array(COLS).fill(null));
    }
    board = remaining;
    clearingRows = [];

    // Punkte berechnen
    const basePoints = [0, 100, 300, 500, 800][clearedCount] || 0;
    combo++;
    const comboBonus = combo > 0 ? 50 * combo * level : 0;
    addScore(basePoints * level + comboBonus);

    const prevLevel = level;
    lines += clearedCount;
    level = Math.floor(lines / 10) + 1;

    // Feedback-Banner
    const labels = ['', 'EINZEL', 'DOPPELT!', 'DREIFACH!', 'TETRIS!'];
    let text = clearedCount >= 2 ? (labels[clearedCount] || '') : '';
    if (combo >= 1) {
      text = text ? `${text} · COMBO ×${combo + 1}` : `COMBO ×${combo + 1}`;
    }
    if (level > prevLevel) {
      sound.levelUp();
      text = text ? `${text} · LEVEL ${level}!` : `LEVEL ${level}!`;
    }
    if (text) {
      showBanner(text);
    }

    updateStatsUI();
    spawnPiece();
  }

  function addScore(points) {
    score += points;
    if (score > highscore) {
      highscore = score;
      saveHighscore(highscore);
    }
    updateStatsUI();
  }

  function showBanner(text) {
    bannerEl.textContent = text;
    bannerEl.classList.add('show');
    if (bannerTimeout) clearTimeout(bannerTimeout);
    bannerTimeout = setTimeout(() => {
      bannerEl.classList.remove('show');
    }, 950);
  }

  function spawnClearParticles(rows) {
    for (const r of rows) {
      const visibleRow = r - HIDDEN_ROWS;
      if (visibleRow < 0) continue;
      for (let c = 0; c < COLS; c++) {
        const type = board[r][c];
        const color = type ? COLORS[type].fill : '#ffffff';
        for (let i = 0; i < 3; i++) {
          particles.push({
            x: (c + 0.5) * BLOCK_SIZE,
            y: (visibleRow + 0.5) * BLOCK_SIZE,
            vx: (Math.random() - 0.5) * 240,
            vy: (Math.random() - 0.8) * 220,
            size: 3 + Math.random() * 4,
            color,
            life: 0.45 + Math.random() * 0.25,
            maxLife: 0.7,
          });
        }
      }
    }
  }

  function updateParticles(dtSec) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dtSec;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dtSec;
      p.y += p.vy * dtSec;
      p.vy += 480 * dtSec;
    }
  }

  // --- Spiel-Steuerung (Start, Pause, Game Over) ---
  function startNewGame() {
    board = createEmptyBoard();
    bag = [];
    nextQueue = [];
    holdType = null;
    canHold = true;
    score = 0;
    lines = 0;
    level = 1;
    combo = -1;
    clearingRows = [];
    clearTimer = 0;
    particles = [];
    resetInputs();

    state = 'playing';
    hideOverlay();
    updateStatsUI();
    drawHold();
    spawnPiece();
  }

  function togglePause() {
    if (state === 'playing') {
      state = 'paused';
      resetInputs();
      showOverlay('PAUSE', 'Kurze Verschnaufpause.', 'Weiter spielen', false);
    } else if (state === 'paused') {
      state = 'playing';
      hideOverlay();
      lastTime = performance.now();
    }
  }

  function triggerGameOver() {
    state = 'gameover';
    current = null;
    resetInputs();
    sound.gameOver();
    finalScoreEl.textContent = score.toLocaleString('de-DE');
    finalLinesEl.textContent = String(lines);
    finalLevelEl.textContent = String(level);
    showOverlay('GAME OVER', 'Kein Platz mehr für neue Steine.', 'Nochmal spielen', true);
  }

  function showOverlay(title, subtitle, buttonLabel, showStats) {
    overlayTitleEl.textContent = title;
    overlaySubtitleEl.innerHTML = subtitle;
    btnStart.textContent = buttonLabel;
    overlayStatsEl.classList.toggle('hidden', !showStats);
    overlayEl.classList.add('visible');
  }

  function hideOverlay() {
    overlayEl.classList.remove('visible');
  }

  function updateStatsUI() {
    scoreEl.textContent = score.toLocaleString('de-DE');
    highscoreEl.textContent = highscore.toLocaleString('de-DE');
    levelEl.textContent = String(level);
    linesEl.textContent = String(lines);
  }

  function resetInputs() {
    inputState.left.held = false;
    inputState.right.held = false;
    inputState.down.held = false;
  }

  // --- Zeichnen ---
  function drawBlock(context, x, y, size, type, alpha = 1) {
    const palette = COLORS[type];
    context.save();
    context.globalAlpha = alpha;

    const pad = 1;
    const bx = x + pad;
    const by = y + pad;
    const bs = size - pad * 2;
    const radius = Math.max(3, size * 0.14);

    // Grundform mit abgerundeten Ecken
    roundRect(context, bx, by, bs, bs, radius);
    context.fillStyle = palette.fill;
    context.fill();

    // Oberer/Linker Lichtglanz
    context.fillStyle = palette.light;
    context.globalAlpha = alpha * 0.45;
    context.fillRect(bx + 2, by + 2, bs - 4, Math.max(3, bs * 0.16));
    context.fillRect(bx + 2, by + 2, Math.max(3, bs * 0.14), bs - 4);

    // Unterer/Rechter Schatten
    context.fillStyle = palette.dark;
    context.globalAlpha = alpha * 0.5;
    context.fillRect(bx + 2, by + bs - Math.max(3, bs * 0.16) - 1, bs - 4, Math.max(3, bs * 0.16));
    context.fillRect(bx + bs - Math.max(3, bs * 0.14) - 1, by + 2, Math.max(3, bs * 0.14), bs - 4);

    // Dezenter Innen-Highlight
    context.globalAlpha = alpha * 0.22;
    context.fillStyle = '#ffffff';
    roundRect(context, bx + bs * 0.22, by + bs * 0.22, bs * 0.56, bs * 0.56, 2);
    context.fill();

    context.restore();
  }

  function drawGhostBlock(context, x, y, size, type) {
    const palette = COLORS[type];
    const pad = 2;
    context.save();
    roundRect(context, x + pad, y + pad, size - pad * 2, size - pad * 2, 4);
    context.fillStyle = palette.fill;
    context.globalAlpha = 0.14;
    context.fill();
    context.lineWidth = 1.5;
    context.strokeStyle = palette.fill;
    context.globalAlpha = 0.55;
    context.stroke();
    context.restore();
  }

  function roundRect(context, x, y, w, h, r) {
    context.beginPath();
    context.moveTo(x + r, y);
    context.lineTo(x + w - r, y);
    context.quadraticCurveTo(x + w, y, x + w, y + r);
    context.lineTo(x + w, y + h - r);
    context.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    context.lineTo(x + r, y + h);
    context.quadraticCurveTo(x, y + h, x, y + h - r);
    context.lineTo(x, y + r);
    context.quadraticCurveTo(x, y, x + r, y);
    context.closePath();
  }

  function drawBoard() {
    ctx.clearRect(0, 0, boardCanvas.width, boardCanvas.height);

    // Hintergrundgitter
    ctx.strokeStyle = 'rgba(148, 163, 210, 0.07)';
    ctx.lineWidth = 1;
    for (let c = 1; c < COLS; c++) {
      const x = c * BLOCK_SIZE + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, boardCanvas.height);
      ctx.stroke();
    }
    for (let r = 1; r < ROWS; r++) {
      const y = r * BLOCK_SIZE + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(boardCanvas.width, y);
      ctx.stroke();
    }

    // Festgesetzte Steine
    const clearingSet = new Set(clearingRows);
    for (let r = HIDDEN_ROWS; r < TOTAL_ROWS; r++) {
      const visibleRow = r - HIDDEN_ROWS;
      const isClearing = clearingSet.has(r);
      for (let c = 0; c < COLS; c++) {
        const cell = board[r][c];
        if (!cell) continue;
        if (isClearing) {
          // Aufblitz-Animation beim Löschen
          const progress = 1 - clearTimer / LINE_CLEAR_ANIM_MS;
          ctx.save();
          ctx.fillStyle = '#ffffff';
          ctx.globalAlpha = Math.max(0.1, 1 - progress * 0.85);
          ctx.fillRect(c * BLOCK_SIZE + 1, visibleRow * BLOCK_SIZE + 1, BLOCK_SIZE - 2, BLOCK_SIZE - 2);
          ctx.restore();
        } else {
          drawBlock(ctx, c * BLOCK_SIZE, visibleRow * BLOCK_SIZE, BLOCK_SIZE, cell);
        }
      }
    }

    // Ghost Piece & aktiver Stein
    if (current && clearingRows.length === 0) {
      const ghostY = getGhostY();
      const { matrix, x, y, type } = current;

      // Ghost nur zeichnen, wenn er tiefer als der aktive Stein liegt
      if (ghostY > y) {
        for (let r = 0; r < matrix.length; r++) {
          for (let c = 0; c < matrix[r].length; c++) {
            if (!matrix[r][c]) continue;
            const visibleRow = ghostY + r - HIDDEN_ROWS;
            if (visibleRow < 0) continue;
            drawGhostBlock(ctx, (x + c) * BLOCK_SIZE, visibleRow * BLOCK_SIZE, BLOCK_SIZE, type);
          }
        }
      }

      // Aktiver Stein
      for (let r = 0; r < matrix.length; r++) {
        for (let c = 0; c < matrix[r].length; c++) {
          if (!matrix[r][c]) continue;
          const visibleRow = y + r - HIDDEN_ROWS;
          if (visibleRow < 0) continue;
          drawBlock(ctx, (x + c) * BLOCK_SIZE, visibleRow * BLOCK_SIZE, BLOCK_SIZE, type);
        }
      }
    }

    // Partikel
    for (const p of particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      ctx.restore();
    }
  }

  function drawMiniPiece(context, type, centerX, centerY, size, alpha = 1) {
    const matrix = SHAPES[type][0];
    // Echte Bounding-Box der gefüllten Zellen berechnen für perfektes Zentrieren
    let minR = Infinity, maxR = -Infinity, minC = Infinity, maxC = -Infinity;
    for (let r = 0; r < matrix.length; r++) {
      for (let c = 0; c < matrix[r].length; c++) {
        if (matrix[r][c]) {
          if (r < minR) minR = r;
          if (r > maxR) maxR = r;
          if (c < minC) minC = c;
          if (c > maxC) maxC = c;
        }
      }
    }
    const pieceW = (maxC - minC + 1) * size;
    const pieceH = (maxR - minR + 1) * size;
    const startX = centerX - pieceW / 2;
    const startY = centerY - pieceH / 2;

    for (let r = minR; r <= maxR; r++) {
      for (let c = minC; c <= maxC; c++) {
        if (!matrix[r][c]) continue;
        drawBlock(context, startX + (c - minC) * size, startY + (r - minR) * size, size, type, alpha);
      }
    }
  }

  function drawNext() {
    nextCtx.clearRect(0, 0, nextCanvas.width, nextCanvas.height);
    const slotHeight = nextCanvas.height / 4;
    for (let i = 0; i < Math.min(4, nextQueue.length); i++) {
      const size = i === 0 ? 22 : 19;
      drawMiniPiece(
        nextCtx,
        nextQueue[i],
        nextCanvas.width / 2,
        slotHeight * i + slotHeight / 2,
        size,
        i === 0 ? 1 : 0.85
      );
    }
  }

  function drawHold() {
    holdCtx.clearRect(0, 0, holdCanvas.width, holdCanvas.height);
    if (!holdType) return;
    drawMiniPiece(
      holdCtx,
      holdType,
      holdCanvas.width / 2,
      holdCanvas.height / 2,
      22,
      canHold ? 1 : 0.35
    );
  }

  // --- Haupt-Schleife ---
  function update(dtMs) {
    updateParticles(dtMs / 1000);

    if (state !== 'playing') return;

    // Laufende Zeilen-Lösch-Animation abwarten
    if (clearingRows.length > 0) {
      clearTimer -= dtMs;
      if (clearTimer <= 0) {
        finishLineClear();
      }
      return;
    }

    // Kontinuierliche Tastatur-Bewegung (DAS / ARR)
    handleHeldHorizontal(inputState.left, -1, dtMs);
    handleHeldHorizontal(inputState.right, 1, dtMs);

    if (inputState.down.held) {
      inputState.down.elapsed += dtMs;
      while (inputState.down.elapsed >= SOFT_DROP_MS) {
        inputState.down.elapsed -= SOFT_DROP_MS;
        if (movePiece(0, 1)) {
          addScore(1);
        } else {
          break;
        }
      }
    }

    // Gravitation
    if (current) {
      const interval = getGravityIntervalMs();
      dropAccumulator += dtMs;
      while (dropAccumulator >= interval) {
        dropAccumulator -= interval;
        if (!movePiece(0, 1)) {
          break;
        }
      }

      // Lock Delay am Boden
      if (isGrounded) {
        lockTimer += dtMs;
        if (lockTimer >= LOCK_DELAY_MS) {
          lockCurrentPiece();
        }
      }
    }
  }

  function handleHeldHorizontal(keyState, dir, dtMs) {
    if (!keyState.held) return;
    keyState.elapsed += dtMs;
    if (keyState.elapsed >= DAS_MS) {
      keyState.repeatElapsed += dtMs;
      while (keyState.repeatElapsed >= ARR_MS) {
        keyState.repeatElapsed -= ARR_MS;
        if (!movePiece(dir, 0, true)) break;
      }
    }
  }

  function loop(timestamp) {
    const dtMs = Math.min(100, lastTime ? timestamp - lastTime : 16);
    lastTime = timestamp;

    update(dtMs);
    drawBoard();
    requestAnimationFrame(loop);
  }

  // --- Tastatur- & Button-Events ---
  document.addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();

    // Start/Fortsetzen im Overlay per Enter oder Leertaste
    if (state === 'idle' || state === 'gameover') {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        startNewGame();
      }
      return;
    }

    if (key === 'p' || e.code === 'Escape') {
      e.preventDefault();
      togglePause();
      return;
    }

    if (key === 'r' && !e.repeat) {
      e.preventDefault();
      startNewGame();
      return;
    }

    if (state === 'paused') {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        togglePause();
      }
      return;
    }

    if (state !== 'playing') return;

    // Drehen im Uhrzeigersinn mit Pfeil-Hoch (und optional W)
    if (e.code === 'ArrowUp' || key === 'w' || e.code === 'KeyW') {
      e.preventDefault();
      if (!e.repeat) rotatePiece(1);
      return;
    }

    // Optional gegen den Uhrzeigersinn mit "Q"
    if (key === 'q' || e.code === 'KeyQ') {
      e.preventDefault();
      if (!e.repeat) rotatePiece(-1);
      return;
    }

    // Links
    if (key === 'a' || e.code === 'ArrowLeft') {
      e.preventDefault();
      if (!inputState.left.held) {
        inputState.left.held = true;
        inputState.left.elapsed = 0;
        inputState.left.repeatElapsed = 0;
        movePiece(-1, 0, true);
      }
      return;
    }

    // Rechts
    if (key === 'd' || e.code === 'ArrowRight') {
      e.preventDefault();
      if (!inputState.right.held) {
        inputState.right.held = true;
        inputState.right.elapsed = 0;
        inputState.right.repeatElapsed = 0;
        movePiece(1, 0, true);
      }
      return;
    }

    // Soft Drop
    if (key === 's' || e.code === 'ArrowDown') {
      e.preventDefault();
      if (!inputState.down.held) {
        inputState.down.held = true;
        inputState.down.elapsed = 0;
        if (movePiece(0, 1)) addScore(1);
      }
      return;
    }

    // Hard Drop
    if (e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat) hardDrop();
      return;
    }

    // Halten
    if (key === 'c' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      e.preventDefault();
      if (!e.repeat) holdPiece();
    }
  });

  document.addEventListener('keyup', (e) => {
    const key = e.key.toLowerCase();
    if (key === 'a' || e.code === 'ArrowLeft') {
      inputState.left.held = false;
    } else if (key === 'd' || e.code === 'ArrowRight') {
      inputState.right.held = false;
    } else if (key === 's' || e.code === 'ArrowDown') {
      inputState.down.held = false;
    }
  });

  // Bei Fensterwechsel automatisch pausieren, damit man nicht verliert
  window.addEventListener('blur', () => {
    resetInputs();
    if (state === 'playing') {
      togglePause();
    }
  });

  btnStart.addEventListener('click', () => {
    if (state === 'paused') {
      togglePause();
    } else {
      startNewGame();
    }
  });

  btnPause.addEventListener('click', () => {
    if (state === 'playing' || state === 'paused') {
      togglePause();
    }
  });

  btnRestart.addEventListener('click', () => {
    startNewGame();
  });

  btnSound.addEventListener('click', () => {
    sound.enabled = !sound.enabled;
    soundIcon.textContent = sound.enabled ? '🔊' : '🔇';
  });

  // Touch / On-Screen Buttons
  document.querySelectorAll('.touch-btn').forEach((btn) => {
    const action = btn.dataset.action;
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (state !== 'playing') return;
      switch (action) {
        case 'left':
          movePiece(-1, 0, true);
          break;
        case 'right':
          movePiece(1, 0, true);
          break;
        case 'down':
          if (movePiece(0, 1)) addScore(1);
          break;
        case 'rotate':
          rotatePiece(1);
          break;
        case 'hardDrop':
          hardDrop();
          break;
        case 'hold':
          holdPiece();
          break;
      }
    });
  });

  // Initialisierung
  board = createEmptyBoard();
  updateStatsUI();
  drawBoard();
  requestAnimationFrame(loop);
})();
