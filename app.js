import { GAME_DATA } from './game-data.js';

const SIZE = GAME_DATA.app.boardSize;
const EMPTY = 0;
const BLACK = GAME_DATA.players.black.id; // 1
const WHITE = GAME_DATA.players.white.id; // 2

const opponentOf = (player) => (player === BLACK ? WHITE : BLACK);
const playerInfo = (player) => (player === BLACK ? GAME_DATA.players.black : GAME_DATA.players.white);
const formatCoord = (row, col) => `${GAME_DATA.app.colLabels[col]}${GAME_DATA.app.rowLabels[row]}`;

/* ==========================================================================
   1. Physical-Modeling Audio Synthesizer (Web Audio API - zero audio files)
      設計根拠: doc/reversi_audio_synthesis.md
   ========================================================================== */
class SoundEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.masterComp = null;
    this.dryGain = null;
    this.wetGain = null;
    this.convolver = null;
    this.noiseBuffer = null;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
  }

  unlock() {
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        try {
          this.ctx = new AudioCtx();
          this.setupAudioGraph();
        } catch {
          this.ctx = null;
        }
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setupAudioGraph() {
    const ctx = this.ctx;
    const room = GAME_DATA.soundPresets.room;

    // Dynamics compressor keeps multi-disc flip cascades punchy without clipping
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.setValueAtTime(-14, ctx.currentTime);
    comp.knee.setValueAtTime(18, ctx.currentTime);
    comp.ratio.setValueAtTime(4, ctx.currentTime);
    comp.attack.setValueAtTime(0.003, ctx.currentTime);
    comp.release.setValueAtTime(0.12, ctx.currentTime);
    comp.connect(ctx.destination);

    const dryGain = ctx.createGain();
    dryGain.gain.setValueAtTime(room.dryGain, ctx.currentTime);
    dryGain.connect(comp);

    const wetGain = ctx.createGain();
    wetGain.gain.setValueAtTime(room.wetGain, ctx.currentTime);
    wetGain.connect(comp);

    // Synthesized short early-reflection impulse response (tabletop + room feel)
    const convolver = ctx.createConvolver();
    convolver.buffer = this.createEarlyReflectionIR(room.irDurationSec, room.earlyReflectionCount);
    convolver.connect(wetGain);

    // Shared reusable white-noise buffer (~0.12s)
    const noiseLen = Math.floor(ctx.sampleRate * 0.12);
    const noiseBuffer = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < noiseLen; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }

    this.masterComp = comp;
    this.dryGain = dryGain;
    this.wetGain = wetGain;
    this.convolver = convolver;
    this.noiseBuffer = noiseBuffer;
  }

  createEarlyReflectionIR(durationSec, reflectionCount) {
    const ctx = this.ctx;
    const sampleRate = ctx.sampleRate;
    const length = Math.max(1, Math.floor(sampleRate * durationSec));
    const ir = ctx.createBuffer(2, length, sampleRate);
    const left = ir.getChannelData(0);
    const right = ir.getChannelData(1);

    for (let i = 0; i < reflectionCount; i += 1) {
      const progress = (i + 1) / (reflectionCount + 1);
      const baseIdx = Math.floor(progress * progress * (length * 0.85));
      const jitter = Math.floor((Math.random() - 0.5) * 40);
      const idx = Math.max(1, Math.min(length - 1, baseIdx + jitter));
      const decay = Math.pow(0.42, progress);
      left[idx] += (Math.random() * 2 - 1) * decay;
      const rightIdx = Math.max(1, Math.min(length - 1, idx + Math.floor((Math.random() - 0.5) * 32)));
      right[rightIdx] += (Math.random() * 2 - 1) * decay;
    }
    return ir;
  }

  connectToBus(node, panValue = 0) {
    const ctx = this.ctx;
    let out = node;
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-0.55, Math.min(0.55, panValue)), ctx.currentTime);
      node.connect(panner);
      out = panner;
    }
    out.connect(this.dryGain);
    out.connect(this.convolver);
  }

  colToPan(col) {
    if (typeof col !== 'number' || Number.isNaN(col)) return 0;
    return ((col / (SIZE - 1)) * 2 - 1) * 0.42;
  }

  // Synthesizes one rigid disc-on-board impact (transient noise + modal plastic ring + wood body)
  triggerImpact(time, preset, gainScale, pitchScale, panValue, includeScrape = false) {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuffer) return;

    const voiceGain = ctx.createGain();
    voiceGain.gain.setValueAtTime(preset.masterGain * gainScale, time);
    this.connectToBus(voiceGain, panValue);

    // Optional ultra-brief lift/slide scrape right before a disc flips
    if (includeScrape && preset.scrapeFreq) {
      const scrapeStart = Math.max(ctx.currentTime, time - preset.scrapeDuration * 0.9);
      const scrapeSrc = ctx.createBufferSource();
      scrapeSrc.buffer = this.noiseBuffer;

      const scrapeFilter = ctx.createBiquadFilter();
      scrapeFilter.type = 'bandpass';
      scrapeFilter.frequency.setValueAtTime(preset.scrapeFreq * pitchScale, scrapeStart);
      scrapeFilter.Q.setValueAtTime(preset.scrapeQ, scrapeStart);

      const scrapeEnv = ctx.createGain();
      scrapeEnv.gain.setValueAtTime(0.0001, scrapeStart);
      scrapeEnv.gain.linearRampToValueAtTime(preset.scrapeGain * gainScale, scrapeStart + 0.004);
      scrapeEnv.gain.exponentialRampToValueAtTime(0.0001, scrapeStart + preset.scrapeDuration);

      scrapeSrc.connect(scrapeFilter);
      scrapeFilter.connect(scrapeEnv);
      scrapeEnv.connect(voiceGain);
      scrapeSrc.start(scrapeStart);
      scrapeSrc.stop(scrapeStart + preset.scrapeDuration + 0.01);
    }

    // Layer 1: Hard Hertzian-like impact transient (high-pass noise click)
    const transSrc = ctx.createBufferSource();
    transSrc.buffer = this.noiseBuffer;

    const transFilter = ctx.createBiquadFilter();
    transFilter.type = 'highpass';
    transFilter.frequency.setValueAtTime(preset.transientHighpass * pitchScale, time);

    const transEnv = ctx.createGain();
    transEnv.gain.setValueAtTime(0.0001, time);
    transEnv.gain.linearRampToValueAtTime(preset.transientGain, time + 0.0012);
    transEnv.gain.exponentialRampToValueAtTime(0.0001, time + preset.transientDecay);

    transSrc.connect(transFilter);
    transFilter.connect(transEnv);
    transEnv.connect(voiceGain);
    transSrc.start(time);
    transSrc.stop(time + preset.transientDecay + 0.015);

    // Layer 2: ABS / Melamine resin modal shell resonances
    preset.modes.forEach((mode) => {
      const freq = mode.freq * pitchScale;
      const decay = mode.decay * (0.92 + Math.random() * 0.16);

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, time);

      const resonator = ctx.createBiquadFilter();
      resonator.type = 'bandpass';
      resonator.frequency.setValueAtTime(freq, time);
      resonator.Q.setValueAtTime(mode.q, time);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, time);
      env.gain.linearRampToValueAtTime(mode.gain, time + 0.0015);
      env.gain.exponentialRampToValueAtTime(0.0001, time + decay);

      osc.connect(resonator);
      resonator.connect(env);
      env.connect(voiceGain);
      osc.start(time);
      osc.stop(time + decay + 0.015);
    });

    // Layer 3: Wooden board / tabletop body thud
    const bodyOsc = ctx.createOscillator();
    bodyOsc.type = 'triangle';
    bodyOsc.frequency.setValueAtTime(preset.bodyStart * pitchScale, time);
    bodyOsc.frequency.exponentialRampToValueAtTime(
      Math.max(40, preset.bodyEnd * pitchScale),
      time + preset.bodyDecay
    );

    const bodyLP = ctx.createBiquadFilter();
    bodyLP.type = 'lowpass';
    bodyLP.frequency.setValueAtTime(preset.bodyLowpass || 650, time);

    const bodyEnv = ctx.createGain();
    bodyEnv.gain.setValueAtTime(0.0001, time);
    bodyEnv.gain.linearRampToValueAtTime(preset.bodyGain, time + 0.002);
    bodyEnv.gain.exponentialRampToValueAtTime(0.0001, time + preset.bodyDecay);

    bodyOsc.connect(bodyLP);
    bodyLP.connect(bodyEnv);
    bodyEnv.connect(voiceGain);
    bodyOsc.start(time);
    bodyOsc.stop(time + preset.bodyDecay + 0.015);
  }

  playDiscEvent(preset, col = 3.5, delaySec = 0, includeScrape = false, velocity = 1.0) {
    if (!this.enabled) return;
    this.unlock();
    if (!this.ctx || !this.noiseBuffer) return;

    const jitter = 1 + (Math.random() * 2 - 1) * preset.pitchJitter;
    const velJitter = velocity * (0.9 + Math.random() * 0.18);
    const startTime = this.ctx.currentTime + Math.max(0, delaySec);
    const pan = this.colToPan(col);

    // Primary impact
    this.triggerImpact(startTime, preset, velJitter, jitter, pan, includeScrape);

    // Realistic micro-bounces / chattering as the rigid disc settles on the board
    preset.bounces.forEach((b) => {
      const bounceDelay = b.delaySec * (0.9 + Math.random() * 0.22);
      this.triggerImpact(
        startTime + bounceDelay,
        preset,
        velJitter * b.gainScale,
        jitter * b.pitchScale,
        pan,
        false
      );
    });
  }

  playSoftTap(preset) {
    if (!this.enabled) return;
    this.unlock();
    if (!this.ctx || !this.noiseBuffer) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const jitter = 0.96 + Math.random() * 0.08;

    const bus = ctx.createGain();
    bus.gain.setValueAtTime(1, now);
    this.connectToBus(bus, 0);

    // Subtle fingertip contact noise
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(preset.noiseFreq * jitter, now);
    bp.Q.setValueAtTime(1.6, now);
    const nEnv = ctx.createGain();
    nEnv.gain.setValueAtTime(0.0001, now);
    nEnv.gain.linearRampToValueAtTime(preset.noiseGain, now + 0.0015);
    nEnv.gain.exponentialRampToValueAtTime(0.0001, now + preset.noiseDecay);
    src.connect(bp);
    bp.connect(nEnv);
    nEnv.connect(bus);
    src.start(now);
    src.stop(now + preset.noiseDecay + 0.01);

    // Muted wooden tap body
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(preset.bodyStart * jitter, now);
    osc.frequency.exponentialRampToValueAtTime(preset.bodyEnd * jitter, now + preset.bodyDecay);
    const bEnv = ctx.createGain();
    bEnv.gain.setValueAtTime(0.0001, now);
    bEnv.gain.linearRampToValueAtTime(preset.bodyGain, now + 0.002);
    bEnv.gain.exponentialRampToValueAtTime(0.0001, now + preset.bodyDecay);
    osc.connect(bEnv);
    bEnv.connect(bus);
    osc.start(now);
    osc.stop(now + preset.bodyDecay + 0.01);

    preset.modes.forEach((m) => {
      const mOsc = ctx.createOscillator();
      mOsc.type = 'sine';
      mOsc.frequency.setValueAtTime(m.freq * jitter, now);
      const mEnv = ctx.createGain();
      mEnv.gain.setValueAtTime(0.0001, now);
      mEnv.gain.linearRampToValueAtTime(m.gain, now + 0.0015);
      mEnv.gain.exponentialRampToValueAtTime(0.0001, now + m.decay);
      mOsc.connect(mEnv);
      mEnv.connect(bus);
      mOsc.start(now);
      mOsc.stop(now + m.decay + 0.01);
    });
  }

  playTone(preset) {
    if (!this.enabled) return;
    this.unlock();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = preset.type || 'sine';
    osc.frequency.setValueAtTime(preset.freq, now);
    if (preset.endFreq) {
      osc.frequency.exponentialRampToValueAtTime(preset.endFreq, now + preset.duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(preset.gain, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + preset.duration);

    osc.connect(gain);
    gain.connect(this.masterComp || this.ctx.destination);
    osc.start(now);
    osc.stop(now + preset.duration + 0.02);
  }

  playSequence(preset) {
    if (!this.enabled) return;
    this.unlock();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    preset.notes.forEach((freq, idx) => {
      const start = now + idx * preset.step;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(preset.gain, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + preset.step * 1.9);
      osc.connect(gain);
      gain.connect(this.masterComp || this.ctx.destination);
      osc.start(start);
      osc.stop(start + preset.step * 2.1);
    });
  }

  playWhoosh(preset) {
    if (!this.enabled) return;
    this.unlock();
    if (!this.ctx || !this.noiseBuffer) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.setValueAtTime(1.4, now);
    bp.frequency.setValueAtTime(preset.startFreq, now);
    bp.frequency.exponentialRampToValueAtTime(preset.peakFreq, now + preset.duration * 0.35);
    bp.frequency.exponentialRampToValueAtTime(preset.endFreq, now + preset.duration);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(preset.gain, now + preset.duration * 0.18);
    env.gain.exponentialRampToValueAtTime(0.0001, now + preset.duration);

    src.connect(bp);
    bp.connect(env);
    env.connect(this.masterComp || ctx.destination);
    src.start(now);
    src.stop(now + preset.duration + 0.04);
  }

  select() { this.playSoftTap(GAME_DATA.soundPresets.select); }
  cancel() { this.playSoftTap(GAME_DATA.soundPresets.cancel); }
  place(col = 3.5) {
    this.playDiscEvent(GAME_DATA.soundPresets.place, col, 0, false, 1.0);
  }
  flip(col = 3.5, delaySec = 0, velocity = 0.92) {
    this.playDiscEvent(GAME_DATA.soundPresets.flip, col, delaySec, true, velocity);
  }
  pass()        { this.playTone(GAME_DATA.soundPresets.pass); }
  win()         { this.playSequence(GAME_DATA.soundPresets.win); }
  lose()        { this.playSequence(GAME_DATA.soundPresets.lose); }
  draw()        { this.playSequence(GAME_DATA.soundPresets.draw); }
  edgeGlint()   { this.playSequence(GAME_DATA.soundPresets.edgeGlint); }
  cornerChime() { this.playSequence(GAME_DATA.soundPresets.cornerChime); }
  flameWhoosh(isMega = false) {
    this.playWhoosh(isMega ? GAME_DATA.soundPresets.megaFlameWhoosh : GAME_DATA.soundPresets.flameWhoosh);
  }
  leadChange()     { this.playSequence(GAME_DATA.soundPresets.leadChange); }
  endgamePulse()   { this.playTone(GAME_DATA.soundPresets.endgamePulse); }
  multiAxisSweep() { this.playSequence(GAME_DATA.soundPresets.multiAxisSweep); }
}

/* ==========================================================================
   2. On-Memory Apple Touch Icon Generator (zero repo PNG files)
   ========================================================================== */
function generateMemoryAppleTouchIcon() {
  const link = document.getElementById('apple-touch-icon-link');
  if (!link) return;

  try {
    const canvas = document.createElement('canvas');
    canvas.width = 180;
    canvas.height = 180;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Wood background
    const woodGrad = ctx.createLinearGradient(0, 0, 180, 180);
    woodGrad.addColorStop(0, '#8b5a2b');
    woodGrad.addColorStop(1, '#4e2e14');
    ctx.fillStyle = woodGrad;
    ctx.fillRect(0, 0, 180, 180);

    // Emerald felt inner square
    const feltGrad = ctx.createLinearGradient(14, 14, 166, 166);
    feltGrad.addColorStop(0, '#1b6b47');
    feltGrad.addColorStop(1, '#0d4029');
    ctx.fillStyle = feltGrad;
    ctx.beginPath();
    ctx.roundRect(14, 14, 152, 152, 20);
    ctx.fill();

    // Grid lines
    ctx.strokeStyle = 'rgba(6, 30, 18, 0.6)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(90, 22);
    ctx.lineTo(90, 158);
    ctx.moveTo(22, 90);
    ctx.lineTo(158, 90);
    ctx.stroke();

    const drawDisc = (x, y, isBlack) => {
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath();
      ctx.arc(x, y + 3, 22, 0, Math.PI * 2);
      ctx.fill();

      const grad = ctx.createRadialGradient(x - 7, y - 7, 3, x, y, 24);
      if (isBlack) {
        grad.addColorStop(0, '#50565d');
        grad.addColorStop(0.5, '#1d2024');
        grad.addColorStop(1, '#0a0c0e');
      } else {
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.7, '#f0efe9');
        grad.addColorStop(1, '#c9c6bc');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, 22, 0, Math.PI * 2);
      ctx.fill();
    };

    drawDisc(56, 56, false);
    drawDisc(124, 56, true);
    drawDisc(56, 124, true);
    drawDisc(124, 124, false);

    link.href = canvas.toDataURL('image/png');
  } catch {
    // Fallback keeps ./icon.svg
  }
}

/* ==========================================================================
   3. Pure Othello Rules Engine
   ========================================================================== */
function createInitialBoard() {
  const board = Array.from({ length: SIZE }, () => Array(SIZE).fill(EMPTY));
  GAME_DATA.initialPieces.forEach(({ row, col, player }) => {
    board[row][col] = player;
  });
  return board;
}

function cloneBoard(board) {
  return board.map((row) => row.slice());
}

function getFlips(board, row, col, player) {
  if (board[row][col] !== EMPTY) return [];
  const opp = opponentOf(player);
  const flips = [];

  for (const [dr, dc] of GAME_DATA.directions) {
    let r = row + dr;
    let c = col + dc;
    const line = [];
    while (r >= 0 && r < SIZE && c >= 0 && c < SIZE && board[r][c] === opp) {
      line.push([r, c]);
      r += dr;
      c += dc;
    }
    if (line.length > 0 && r >= 0 && r < SIZE && c >= 0 && c < SIZE && board[r][c] === player) {
      flips.push(...line);
    }
  }
  return flips;
}

function getLegalMoves(board, player) {
  const moves = [];
  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) {
      if (board[r][c] !== EMPTY) continue;
      const flips = getFlips(board, r, c, player);
      if (flips.length > 0) {
        moves.push({ row: r, col: c, flips });
      }
    }
  }
  return moves;
}

function applyMove(board, row, col, player, flips) {
  const next = cloneBoard(board);
  next[row][col] = player;
  for (const [r, c] of flips) {
    next[r][c] = player;
  }
  return next;
}

function countDiscs(board) {
  let black = 0;
  let white = 0;
  let empty = 0;
  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) {
      if (board[r][c] === BLACK) black += 1;
      else if (board[r][c] === WHITE) white += 1;
      else empty += 1;
    }
  }
  return { black, white, empty };
}

/* ==========================================================================
   4. CPU AI Engine (Easy / Normal / Strong with Alpha-Beta Endgame Solver)
   ========================================================================== */
function evaluateBoard(board, aiPlayer, isExact) {
  const opp = opponentOf(aiPlayer);
  let aiCount = 0;
  let oppCount = 0;
  let posScore = 0;

  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) {
      const cell = board[r][c];
      if (cell === aiPlayer) {
        aiCount += 1;
        posScore += GAME_DATA.positionWeights[r][c];
      } else if (cell === opp) {
        oppCount += 1;
        posScore -= GAME_DATA.positionWeights[r][c];
      }
    }
  }

  if (isExact) {
    return (aiCount - oppCount) * 1000;
  }

  // Mobility factor
  const aiMoves = getLegalMoves(board, aiPlayer).length;
  const oppMoves = getLegalMoves(board, opp).length;
  const mobility = (aiMoves - oppMoves) * 6;

  // Dynamic corner proximity adjustment when corner is already captured
  let cornerBonus = 0;
  const corners = [
    [0, 0, [[0, 1], [1, 0], [1, 1]]],
    [0, 7, [[0, 6], [1, 7], [1, 6]]],
    [7, 0, [[6, 0], [7, 1], [6, 1]]],
    [7, 7, [[6, 7], [7, 6], [6, 6]]],
  ];
  for (const [cr, cc, adj] of corners) {
    const owner = board[cr][cc];
    if (owner !== EMPTY) {
      const sign = owner === aiPlayer ? 1 : -1;
      for (const [ar, ac] of adj) {
        if (board[ar][ac] === owner) cornerBonus += sign * 28;
      }
    }
  }

  return posScore + mobility + cornerBonus;
}

function minimax(board, currentPlayer, aiPlayer, depth, alpha, beta, exactMode, passedPrev) {
  const counts = countDiscs(board);
  if (counts.empty === 0) {
    const diff = aiPlayer === BLACK ? counts.black - counts.white : counts.white - counts.black;
    return diff * 1000;
  }

  const moves = getLegalMoves(board, currentPlayer);
  if (moves.length === 0) {
    if (passedPrev) {
      const diff = aiPlayer === BLACK ? counts.black - counts.white : counts.white - counts.black;
      return diff * 1000;
    }
    return minimax(board, opponentOf(currentPlayer), aiPlayer, depth, alpha, beta, exactMode, true);
  }

  if (depth <= 0 && !exactMode) {
    return evaluateBoard(board, aiPlayer, false);
  }

  // Move ordering by static weight improves pruning speed dramatically
  moves.sort((a, b) => GAME_DATA.positionWeights[b.row][b.col] - GAME_DATA.positionWeights[a.row][a.col]);

  const maximizing = currentPlayer === aiPlayer;
  let best = maximizing ? -Infinity : Infinity;

  for (const move of moves) {
    const nextBoard = applyMove(board, move.row, move.col, currentPlayer, move.flips);
    const score = minimax(
      nextBoard,
      opponentOf(currentPlayer),
      aiPlayer,
      exactMode ? depth : depth - 1,
      alpha,
      beta,
      exactMode,
      false
    );
    if (maximizing) {
      if (score > best) best = score;
      if (best > alpha) alpha = best;
    } else {
      if (score < best) best = score;
      if (best < beta) beta = best;
    }
    if (beta <= alpha) break;
  }
  return best;
}

function chooseCpuMove(board, aiPlayer, levelId) {
  const moves = getLegalMoves(board, aiPlayer);
  if (moves.length === 0) return null;
  if (moves.length === 1) return moves[0];

  const cfg = GAME_DATA.cpuLevels.find((l) => l.id === levelId) || GAME_DATA.cpuLevels[1];
  const { empty } = countDiscs(board);

  // Easy: friendly beginner opponent
  if (cfg.strategy === 'easy') {
    if (Math.random() < cfg.randomness) {
      return moves[Math.floor(Math.random() * moves.length)];
    }
    // Prefer small/safe flips randomly
    const sorted = [...moves].sort((a, b) => a.flips.length - b.flips.length);
    const pool = sorted.slice(0, Math.max(2, Math.ceil(sorted.length / 2)));
    return pool[Math.floor(Math.random() * pool.length)];
  }

  const exactMode = cfg.endgameSolveEmpty > 0 && empty <= cfg.endgameSolveEmpty;
  const searchDepth = exactMode ? empty : cfg.depth - 1;

  const scored = moves.map((move) => {
    const next = applyMove(board, move.row, move.col, aiPlayer, move.flips);
    const score = minimax(
      next,
      opponentOf(aiPlayer),
      aiPlayer,
      searchDepth,
      -Infinity,
      Infinity,
      exactMode,
      false
    );
    return { move, score: score + (Math.random() * cfg.randomness * 25) };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0].move;
}

/* ==========================================================================
   5. Safe LocalStorage Persistence
   ========================================================================== */
function safeReadJSON(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return structuredClone(fallback);
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : structuredClone(fallback);
  } catch {
    return structuredClone(fallback);
  }
}

function safeWriteJSON(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

function mergeStats(loaded) {
  const def = structuredClone(GAME_DATA.defaultStats);
  if (!loaded || typeof loaded !== 'object') return def;
  return {
    cpu: {
      easy: { ...def.cpu.easy, ...(loaded.cpu?.easy || {}) },
      normal: { ...def.cpu.normal, ...(loaded.cpu?.normal || {}) },
      hard: { ...def.cpu.hard, ...(loaded.cpu?.hard || {}) },
    },
    bestDiff: Number(loaded.bestDiff) || 0,
    currentStreak: Number(loaded.currentStreak) || 0,
    bestStreak: Number(loaded.bestStreak) || 0,
  };
}

/* ==========================================================================
   5b. Procedural Canvas 2D Flame & Fire Pillar Engine
       (詳しくは doc/realistic_flame_rendering.md を参照)
   - オフスクリーン事前描画スプライトによるモバイル60fps対応
   - 加算合成（lighter）による黒体放射の白熱コア表現
   - 浮力＋多周波疑似カールノイズ乱流＋火柱中心復元力
   - 通常合成（source-over）の煙プルームとモーションストリーク付き火の粉
   - 非描画時は requestAnimationFrame を自動停止して省電力化
   ========================================================================== */
class FireEffectEngine {
  constructor(canvas, boardGrid) {
    this.canvas = canvas;
    this.boardGrid = boardGrid;
    this.ctx = canvas ? canvas.getContext('2d', { alpha: true }) : null;
    this.sprites = this.ctx ? this.createSprites() : null;

    this.width = 0;
    this.height = 0;
    this.dpr = 1;

    this.emitters = [];
    this.flames = [];
    this.smoke = [];
    this.embers = [];
    this.flashes = [];
    this.rings = [];
    this.beams = [];
    this.sweeps = [];
    this.rimGlows = [];
    this.edgeSeals = [];

    this.rafId = null;
    this.lastTime = 0;
    this.elapsed = 0;

    this.reducedMotionQuery =
      typeof window !== 'undefined' && window.matchMedia
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    this.boundLoop = (ts) => this.loop(ts);
  }

  createRadialSprite(size, stops) {
    const off = document.createElement('canvas');
    off.width = size;
    off.height = size;
    const ctx = off.getContext('2d');
    const c = size * 0.5;
    const g = ctx.createRadialGradient(c, c, 0, c, c, c);
    for (let i = 0; i < stops.length; i += 1) {
      g.addColorStop(stops[i][0], stops[i][1]);
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    return off;
  }

  createSprites() {
    return {
      whiteHot: this.createRadialSprite(64, [
        [0.0, 'rgba(255, 255, 246, 1.0)'],
        [0.24, 'rgba(255, 242, 172, 0.90)'],
        [0.54, 'rgba(255, 192, 68, 0.34)'],
        [0.82, 'rgba(255, 120, 12, 0.06)'],
        [1.0, 'rgba(255, 90, 0, 0.0)'],
      ]),
      yellow: this.createRadialSprite(64, [
        [0.0, 'rgba(255, 232, 108, 0.96)'],
        [0.32, 'rgba(255, 178, 38, 0.66)'],
        [0.68, 'rgba(238, 92, 10, 0.16)'],
        [1.0, 'rgba(180, 42, 4, 0.0)'],
      ]),
      orange: this.createRadialSprite(64, [
        [0.0, 'rgba(255, 138, 28, 0.92)'],
        [0.38, 'rgba(228, 66, 10, 0.54)'],
        [0.72, 'rgba(164, 28, 4, 0.12)'],
        [1.0, 'rgba(92, 12, 4, 0.0)'],
      ]),
      crimson: this.createRadialSprite(64, [
        [0.0, 'rgba(208, 44, 14, 0.80)'],
        [0.42, 'rgba(128, 20, 8, 0.36)'],
        [0.78, 'rgba(64, 12, 6, 0.07)'],
        [1.0, 'rgba(32, 8, 4, 0.0)'],
      ]),
      smoke: this.createRadialSprite(64, [
        [0.0, 'rgba(48, 40, 36, 0.36)'],
        [0.45, 'rgba(34, 30, 28, 0.18)'],
        [0.78, 'rgba(24, 22, 22, 0.05)'],
        [1.0, 'rgba(20, 18, 18, 0.0)'],
      ]),
      bounce: this.createRadialSprite(96, [
        [0.0, 'rgba(255, 232, 150, 0.88)'],
        [0.30, 'rgba(255, 148, 42, 0.48)'],
        [0.66, 'rgba(220, 62, 12, 0.14)'],
        [1.0, 'rgba(160, 24, 0, 0.0)'],
      ]),
      ember: this.createRadialSprite(32, [
        [0.0, 'rgba(255, 254, 224, 1.0)'],
        [0.36, 'rgba(255, 198, 64, 0.78)'],
        [0.72, 'rgba(255, 98, 14, 0.22)'],
        [1.0, 'rgba(255, 60, 0, 0.0)'],
      ]),
      cyanSpark: this.createRadialSprite(32, [
        [0.0, 'rgba(236, 254, 255, 1.0)'],
        [0.34, 'rgba(94, 234, 212, 0.85)'],
        [0.68, 'rgba(20, 184, 166, 0.28)'],
        [1.0, 'rgba(13, 148, 136, 0.0)'],
      ]),
    };
  }

  syncSize() {
    if (!this.canvas || !this.ctx) return false;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH || this.dpr !== dpr) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
      this.dpr = dpr;
    }
    this.width = rect.width;
    this.height = rect.height;
    return true;
  }

  getCellCenter(row, col) {
    if (!this.canvas || !this.boardGrid) return null;
    const canvasRect = this.canvas.getBoundingClientRect();
    const gridRect = this.boardGrid.getBoundingClientRect();
    if (canvasRect.width <= 0 || gridRect.width <= 0) return null;
    const cellSize = gridRect.width / SIZE;
    return {
      x: gridRect.left - canvasRect.left + (col + 0.5) * cellSize,
      y: gridRect.top - canvasRect.top + (row + 0.5) * cellSize,
      cellSize,
    };
  }

  sampleCellEdgePoint(cx, cy, cellSize, edgeIdx = Math.floor(Math.random() * 4)) {
    const half = cellSize * 0.465;
    const t = (Math.random() - 0.5) * 2 * half;
    if (edgeIdx === 0) return { px: cx + t, py: cy - half, edgeIdx, nx: 0, ny: -1 }; // Top
    if (edgeIdx === 1) return { px: cx + t, py: cy + half, edgeIdx, nx: 0, ny: 1 };  // Bottom
    if (edgeIdx === 2) return { px: cx - half, py: cy + t, edgeIdx, nx: -1, ny: 0 }; // Left
    return { px: cx + half, py: cy + t, edgeIdx, nx: 1, ny: 0 };                     // Right
  }

  emitCellAt(row, col, isMega = false) {
    if (!this.ctx || !this.sprites) return;
    if (!this.syncSize()) return;
    const pos = this.getCellCenter(row, col);
    if (!pos) return;

    const { x, y, cellSize } = pos;
    const cfg = isMega ? GAME_DATA.fx.firePillar : GAME_DATA.fx.flame;
    const reduced = this.reducedMotionQuery?.matches === true;

    // Layer 1: Burning 4-edge cell perimeter glow (leaves disc center crisp & legible)
    this.rimGlows.push({
      x,
      y,
      cellSize,
      age: 0,
      life: isMega ? 0.68 : 0.52,
      isMega,
    });

    if (reduced) {
      this.startLoop();
      return;
    }

    // Continuous emitter distributing shallow flames evenly along all 4 cell borders
    const streamRate = isMega ? 92 : 56;
    this.emitters.push({
      x,
      y,
      cellSize,
      isMega,
      cfg,
      age: 0,
      duration: cfg.emitDurationSec,
      acc: 0,
      rate: streamRate,
      smokeAcc: 0,
      smokeRate: cfg.smokeCount / Math.max(cfg.emitDurationSec, 0.15),
    });

    // Immediate 4-edge ignition burst so all 4 borders light up cleanly on frame 0
    const initialCount = Math.round(cfg.burstParticles * 0.6);
    for (let i = 0; i < initialCount; i += 1) {
      this.spawnFlameParticle(x, y, cellSize, cfg, isMega, i % 4, i < 8);
    }

    // Thin wisps rising from top/side borders
    const initSmoke = Math.max(1, Math.round(cfg.smokeCount * 0.4));
    for (let s = 0; s < initSmoke; s += 1) {
      this.spawnSmokeParticle(x, y, cellSize, isMega);
    }

    // Tiny embers popping off the 4 burning cell edges
    for (let e = 0; e < cfg.emberCount; e += 1) {
      this.spawnEmber(x, y, cellSize, isMega, e % 4);
    }

    this.startLoop();
  }

  spawnFlameParticle(cx, cy, cellSize, cfg, isMega, edgeIdx = Math.floor(Math.random() * 4), forceCore = false) {
    const pt = this.sampleCellEdgePoint(cx, cy, cellSize, edgeIdx);
    const life = cfg.lifeMin + Math.random() * (cfg.lifeMax - cfg.lifeMin);
    const riseMin = cfg.riseSpeedMin ?? 0.38;
    const riseMax = cfg.riseSpeedMax ?? 0.78;
    const baseSpeed = cellSize * (riseMin + Math.random() * (riseMax - riseMin));
    const sizeFactor = isMega ? 0.24 + Math.random() * 0.16 : 0.20 + Math.random() * 0.14;

    // Slight outward kick along edge normal while remaining shallow and hugging the border
    const kickOut = cellSize * (isMega ? 0.22 : 0.12) * (0.4 + Math.random() * 0.8);
    const vx = pt.nx * kickOut + (Math.random() - 0.5) * cellSize * (isMega ? 0.32 : 0.22);
    const vy = pt.ny * kickOut * (pt.edgeIdx === 1 ? -0.45 : 0.55) - baseSpeed;

    this.flames.push({
      x: pt.px,
      y: pt.py,
      originX: pt.px,
      vx,
      vy,
      age: 0,
      life,
      baseSize: cellSize * sizeFactor * cfg.sizeScale,
      seed: Math.random() * Math.PI * 2,
      buoyancy: cfg.buoyancy * (cellSize / 48) * (0.8 + Math.random() * 0.35),
      turbulence: cfg.turbulence * (cellSize / 48) * (0.75 + Math.random() * 0.5),
      isMega,
      isCore: forceCore || Math.random() < (isMega ? 0.38 : 0.26),
      shallow: true,
    });
  }

  spawnSmokeParticle(cx, cy, cellSize, isMega) {
    const pt = this.sampleCellEdgePoint(cx, cy, cellSize, Math.random() < 0.55 ? 0 : Math.floor(Math.random() * 4));
    this.smoke.push({
      x: pt.px,
      y: pt.py - cellSize * 0.08,
      originX: pt.px,
      vx: pt.nx * cellSize * 0.22 + (Math.random() - 0.5) * cellSize * 0.38,
      vy: -cellSize * (isMega ? 0.72 + Math.random() * 0.45 : 0.48 + Math.random() * 0.32),
      age: 0,
      life: (isMega ? 0.55 : 0.45) + Math.random() * 0.25,
      baseSize: cellSize * (isMega ? 0.34 + Math.random() * 0.16 : 0.26 + Math.random() * 0.12),
      seed: Math.random() * Math.PI * 2,
      alpha: isMega ? 0.28 : 0.19,
    });
  }

  spawnEmber(cx, cy, cellSize, isMega, edgeIdx = Math.floor(Math.random() * 4)) {
    const pt = this.sampleCellEdgePoint(cx, cy, cellSize, edgeIdx);
    this.embers.push({
      x: pt.px,
      y: pt.py,
      prevX: pt.px,
      prevY: pt.py,
      originX: pt.px,
      vx: pt.nx * cellSize * (isMega ? 0.95 : 0.55) + (Math.random() - 0.5) * cellSize * 0.65,
      vy: -cellSize * (isMega ? 1.55 + Math.random() * 1.45 : 0.95 + Math.random() * 0.95),
      age: 0,
      life: (isMega ? 0.46 : 0.36) + Math.random() * 0.34,
      size: (isMega ? 1.7 : 1.35) + Math.random() * (isMega ? 1.4 : 1.0),
      seed: Math.random() * Math.PI * 2,
      freq: 10 + Math.random() * 8,
      amp: cellSize * (isMega ? 0.95 : 0.68),
    });
  }

  emitCornerBeamAt(row, col, ownedCorners = 1) {
    if (!this.ctx || !this.sprites) return;
    if (!this.syncSize()) return;
    const pos = this.getCellCenter(row, col);
    if (!pos) return;

    const { x, y, cellSize } = pos;
    const cfg = GAME_DATA.fx.heavenlyBeam;
    const bonusLevel = Math.max(0, ownedCorners - 1);
    const reduced = this.reducedMotionQuery?.matches === true;

    const shaftCount = reduced ? 3 : cfg.shaftCount + bonusLevel * cfg.bonusShaftPerCorner;
    const dustCount = reduced ? 8 : cfg.dustCount + bonusLevel * cfg.bonusDustPerCorner;

    // Slight slant depending on left/right corner for natural sky perspective
    const slantBase = col === 0 ? 0.11 : -0.11;
    const shafts = [];
    for (let i = 0; i < shaftCount; i += 1) {
      const spreadIdx = shaftCount > 1 ? (i / (shaftCount - 1)) - 0.5 : 0;
      const isCoreShaft = i === Math.floor(shaftCount / 2);
      shafts.push({
        angle: slantBase + spreadIdx * 0.24 + (Math.random() - 0.5) * 0.04,
        topWidth: cellSize * (isCoreShaft ? 1.55 : 0.72 + Math.random() * 0.95),
        bottomWidth: cellSize * (isCoreShaft ? 1.15 : 0.52 + Math.random() * 0.58),
        offsetX: (spreadIdx * cellSize * 0.36) + (Math.random() - 0.5) * cellSize * 0.14,
        opacity: isCoreShaft ? 0.44 : 0.18 + Math.random() * 0.22,
        driftPhase: Math.random() * Math.PI * 2,
        driftSpeed: 1.4 + Math.random() * 1.4,
        tone: isCoreShaft ? 'core' : i % 2 === 0 ? 'gold' : 'amber',
      });
    }

    // Floating illuminated dust motes (Tyndall scattering)
    const maxHeight = Math.max(y + cellSize * 0.6, cellSize * 6.5);
    const dust = [];
    for (let d = 0; d < dustCount; d += 1) {
      const hFrac = Math.random();
      const distUp = hFrac * maxHeight;
      const coneHalfW = cellSize * (0.45 + hFrac * 0.95);
      dust.push({
        x: x + Math.sin(slantBase) * distUp + (Math.random() - 0.5) * 2 * coneHalfW,
        y: y - distUp,
        vy: -(cellSize * (0.18 + Math.random() * 0.32)),
        swayAmp: 6 + Math.random() * 14,
        swaySpeed: 1.2 + Math.random() * 2.1,
        phase: Math.random() * Math.PI * 2,
        size: (1.5 + Math.random() * 2.8) * (1 + bonusLevel * 0.1),
        twinkleFreq: 4 + Math.random() * 7,
      });
    }

    this.beams.push({
      x,
      y,
      cellSize,
      age: 0,
      life: cfg.durationSec + bonusLevel * 0.18,
      maxHeight,
      veilAlpha: Math.min(0.36, cfg.veilAlpha + bonusLevel * 0.03),
      slantBase,
      bonusLevel,
      shafts,
      dust,
    });

    // Grounded impact rings
    const ringTotal = 2 + Math.min(2, bonusLevel);
    for (let r = 0; r < ringTotal; r += 1) {
      this.rings.push({
        x,
        y,
        age: -r * 0.14,
        life: 0.72 + r * 0.12,
        startRadius: cellSize * 0.25,
        endRadius: cellSize * (1.85 + r * 0.55 + bonusLevel * 0.2),
        color: r === 0 ? '#fffbeb' : '#fde047',
      });
    }

    this.startLoop();
  }

  emitEdgeSealAt(row, col) {
    if (!this.ctx || !this.sprites || !this.boardGrid) return;
    if (!this.syncSize()) return;
    const canvasRect = this.canvas.getBoundingClientRect();
    const gridRect = this.boardGrid.getBoundingClientRect();
    if (canvasRect.width <= 0 || gridRect.width <= 0) return;

    const cellSize = gridRect.width / SIZE;
    const gridLeft = gridRect.left - canvasRect.left;
    const gridTop = gridRect.top - canvasRect.top;
    const gridRight = gridLeft + gridRect.width;
    const gridBottom = gridTop + gridRect.height;

    const isHorizontal = row === 0 || row === SIZE - 1;
    const isTop = row === 0;
    const isLeft = col === 0;
    const originX = gridLeft + (col + 0.5) * cellSize;
    const originY = gridTop + (row + 0.5) * cellSize;

    // Position right on the captured outer edge line
    const linePos = isHorizontal
      ? (isTop ? gridTop + 2 : gridBottom - 2)
      : (isLeft ? gridLeft + 2 : gridRight - 2);
    const startMin = isHorizontal ? gridLeft : gridTop;
    const startMax = isHorizontal ? gridRight : gridBottom;
    const originAlong = isHorizontal ? originX : originY;
    const inwardDir = isHorizontal ? (isTop ? 1 : -1) : (isLeft ? 1 : -1);

    // Subtle inward crystalline sparks peeling off the sealed edge
    const sparks = [];
    const reduced = this.reducedMotionQuery?.matches === true;
    const sparkCount = reduced ? 4 : 14;
    for (let i = 0; i < sparkCount; i += 1) {
      const sideDir = i % 2 === 0 ? -1 : 1;
      sparks.push({
        alongFrac: Math.random(),
        sideDir,
        inwardOffset: Math.random() * cellSize * 0.58,
        speed: cellSize * (0.28 + Math.random() * 0.52),
        size: 1.8 + Math.random() * 2.4,
        phase: Math.random() * Math.PI * 2,
      });
    }

    this.edgeSeals.push({
      isHorizontal,
      linePos,
      startMin,
      startMax,
      originAlong,
      inwardDir,
      cellSize,
      age: 0,
      life: GAME_DATA.fx.edgeSealDurationSec,
      sparks,
    });

    this.startLoop();
  }

  emitAxisSweepsAt(row, col, sortedFlips) {
    if (!this.ctx || !this.sprites) return;
    if (this.reducedMotionQuery?.matches === true) return;
    if (!this.syncSize()) return;
    const startPos = this.getCellCenter(row, col);
    if (!startPos) return;

    // Group flipped cells by unit direction vector from placed cell
    const axes = new Map();
    for (let i = 0; i < sortedFlips.length; i += 1) {
      const [fr, fc] = sortedFlips[i];
      const dr = Math.sign(fr - row);
      const dc = Math.sign(fc - col);
      const key = `${dr},${dc}`;
      const dist = Math.hypot(fr - row, fc - col);
      const prev = axes.get(key);
      if (!prev || dist > prev.dist) {
        axes.set(key, { row: fr, col: fc, dist });
      }
    }

    if (axes.size < GAME_DATA.fx.multiAxisMinAxes) return false;

    axes.forEach((endCell) => {
      const endPos = this.getCellCenter(endCell.row, endCell.col);
      if (!endPos) return;
      this.sweeps.push({
        x0: startPos.x,
        y0: startPos.y,
        x1: endPos.x,
        y1: endPos.y,
        cellSize: startPos.cellSize,
        age: 0,
        life: GAME_DATA.fx.sweepDurationSec,
      });
    });

    this.startLoop();
    return true;
  }

  clear() {
    this.emitters.length = 0;
    this.flames.length = 0;
    this.smoke.length = 0;
    this.embers.length = 0;
    this.flashes.length = 0;
    this.rings.length = 0;
    this.beams.length = 0;
    this.sweeps.length = 0;
    this.rimGlows.length = 0;
    this.edgeSeals.length = 0;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.ctx && this.canvas) {
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  startLoop() {
    if (this.rafId !== null) return;
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.boundLoop);
  }

  loop(timestamp) {
    const dt = Math.min(0.05, Math.max(0.001, (timestamp - this.lastTime) / 1000));
    this.lastTime = timestamp;
    this.elapsed += dt;

    this.update(dt);
    this.render();

    const active =
      this.emitters.length > 0 ||
      this.flames.length > 0 ||
      this.smoke.length > 0 ||
      this.embers.length > 0 ||
      this.flashes.length > 0 ||
      this.rings.length > 0 ||
      this.beams.length > 0 ||
      this.sweeps.length > 0 ||
      this.rimGlows.length > 0 ||
      this.edgeSeals.length > 0;

    if (active) {
      this.rafId = requestAnimationFrame(this.boundLoop);
    } else {
      this.rafId = null;
      if (this.ctx && this.canvas) {
        this.ctx.setTransform(1, 0, 0, 1, 0, 0);
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      }
    }
  }

  update(dt) {
    const t = this.elapsed;

    // Update continuous emitters (4-edge balanced spawning)
    for (let i = this.emitters.length - 1; i >= 0; i -= 1) {
      const em = this.emitters[i];
      em.age += dt;
      em.acc += em.rate * dt;
      while (em.acc >= 1) {
        em.acc -= 1;
        this.spawnFlameParticle(em.x, em.y, em.cellSize, em.cfg, em.isMega, Math.floor(Math.random() * 4), false);
      }
      em.smokeAcc += em.smokeRate * dt;
      while (em.smokeAcc >= 1) {
        em.smokeAcc -= 1;
        this.spawnSmokeParticle(em.x, em.y, em.cellSize, em.isMega);
      }
      if (em.age >= em.duration) {
        this.emitters.splice(i, 1);
      }
    }

    // Update flashes
    for (let i = this.flashes.length - 1; i >= 0; i -= 1) {
      const fl = this.flashes[i];
      fl.age += dt;
      if (fl.age >= fl.life) this.flashes.splice(i, 1);
    }

    // Update shockwave rings (supports delayed negative age)
    for (let i = this.rings.length - 1; i >= 0; i -= 1) {
      const rg = this.rings[i];
      rg.age += dt;
      if (rg.age >= rg.life) this.rings.splice(i, 1);
    }

    // Update 4-edge rim glows
    for (let i = this.rimGlows.length - 1; i >= 0; i -= 1) {
      const rg = this.rimGlows[i];
      rg.age += dt;
      if (rg.age >= rg.life) this.rimGlows.splice(i, 1);
    }

    // Update edge seal dual runners
    for (let i = this.edgeSeals.length - 1; i >= 0; i -= 1) {
      const es = this.edgeSeals[i];
      es.age += dt;
      if (es.age >= es.life) this.edgeSeals.splice(i, 1);
    }

    // Update multi-axis light sweeps
    for (let i = this.sweeps.length - 1; i >= 0; i -= 1) {
      const sw = this.sweeps[i];
      sw.age += dt;
      if (sw.age >= sw.life) this.sweeps.splice(i, 1);
    }

    // Update volumetric heavenly light beams & dust motes
    for (let i = this.beams.length - 1; i >= 0; i -= 1) {
      const b = this.beams[i];
      b.age += dt;
      if (b.age >= b.life) {
        this.beams.splice(i, 1);
        continue;
      }
      for (let d = 0; d < b.dust.length; d += 1) {
        const m = b.dust[d];
        m.y += m.vy * dt;
        m.x += Math.sin(t * m.swaySpeed + m.phase) * m.swayAmp * dt;
      }
    }

    // Update flame body particles (buoyancy + curl-like multi-octave turbulence + center cohesion)
    const drag = Math.pow(0.14, dt);
    for (let i = this.flames.length - 1; i >= 0; i -= 1) {
      const p = this.flames[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.flames.splice(i, 1);
        continue;
      }
      const prog = p.age / p.life;
      const heat = 1 - prog;

      // Low-freq pillar sway + high-freq edge lick
      const lowCurl = Math.sin(t * 7.2 + p.y * 0.018 + p.seed);
      const highCurl = Math.cos(t * 17.5 + p.y * 0.048 + p.seed * 1.9);
      const turbX = (lowCurl * 0.65 + highCurl * 0.35) * p.turbulence * (0.45 + prog * 0.9);

      // Gentle pull toward column center so fire pillar stays fierce and cohesive
      const restoreX = (p.originX - p.x) * (p.isMega ? 5.2 : 4.2);

      p.vx = (p.vx + (turbX + restoreX) * dt) * drag;
      p.vy -= p.buoyancy * heat * dt;
      p.vy *= Math.pow(0.45, dt);

      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }

    // Update upper smoke wisps
    for (let i = this.smoke.length - 1; i >= 0; i -= 1) {
      const s = this.smoke[i];
      s.age += dt;
      if (s.age >= s.life) {
        this.smoke.splice(i, 1);
        continue;
      }
      const sway = Math.sin(t * 3.8 + s.y * 0.015 + s.seed) * 42;
      s.vx = (s.vx + sway * dt) * Math.pow(0.28, dt);
      s.vy *= Math.pow(0.62, dt);
      s.x += s.vx * dt;
      s.y += s.vy * dt;
    }

    // Update streaking embers
    for (let i = this.embers.length - 1; i >= 0; i -= 1) {
      const e = this.embers[i];
      e.age += dt;
      if (e.age >= e.life) {
        this.embers.splice(i, 1);
        continue;
      }
      e.prevX = e.x;
      e.prevY = e.y;

      const spiral = Math.sin(t * e.freq + e.seed) * e.amp;
      e.vx = (e.vx + spiral * dt * 2.2) * Math.pow(0.22, dt);
      e.vy -= 90 * dt;
      e.x += e.vx * dt;
      e.y += e.vy * dt;
    }
  }

  renderHeavenlyBeam(ctx, b) {
    const prog = b.age / b.life;
    const t = this.elapsed;

    // Fast majestic descent, sustained radiant glow, graceful dissolve
    let envelope;
    if (prog < 0.10) envelope = prog / 0.10;
    else if (prog < 0.42) envelope = 1.0;
    else envelope = Math.pow(1 - (prog - 0.42) / 0.58, 1.55);

    const dropProgress = Math.min(1, prog / 0.16);
    const dropEased = 1 - Math.pow(1 - dropProgress, 3);
    const currentHeight = b.maxHeight * (0.2 + dropEased * 0.85);

    // 1. Subtle Atmospheric Veil (gives contrast so golden shafts read as real light)
    ctx.globalCompositeOperation = 'source-over';
    const veilR = Math.max(this.width, this.height) * 0.72;
    const veilGrad = ctx.createRadialGradient(b.x, b.y, b.cellSize * 0.8, b.x, b.y, veilR);
    veilGrad.addColorStop(0.0, 'rgba(12, 16, 26, 0)');
    veilGrad.addColorStop(0.42, `rgba(10, 14, 24, ${(b.veilAlpha * 0.55 * envelope).toFixed(3)})`);
    veilGrad.addColorStop(1.0, `rgba(8, 12, 20, ${(b.veilAlpha * envelope).toFixed(3)})`);
    ctx.globalAlpha = 1;
    ctx.fillStyle = veilGrad;
    ctx.fillRect(0, 0, this.width, this.height);

    // 2. Multi-Shaft Volumetric Crepuscular Rays (Gaussian soft cross-section + Mie color ramp)
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < b.shafts.length; i += 1) {
      const sh = b.shafts[i];
      const shimmer = 0.84 + Math.sin(t * sh.driftSpeed + sh.driftPhase) * 0.16;
      const widthWave = 0.92 + Math.cos(t * (sh.driftSpeed * 0.7) + sh.driftPhase) * 0.12;
      const alpha = sh.opacity * envelope * shimmer;
      if (alpha <= 0.005) continue;

      const bw = sh.bottomWidth * widthWave;
      const tw = sh.topWidth * widthWave;
      const topY = -currentHeight;

      ctx.save();
      ctx.translate(b.x + sh.offsetX, b.y + b.cellSize * 0.1);
      ctx.rotate(sh.angle);

      // Soft horizontal Gaussian falloff across the beam cross-section
      const halfMax = Math.max(bw, tw) * 0.5;
      const hGrad = ctx.createLinearGradient(-halfMax, 0, halfMax, 0);
      if (sh.tone === 'core') {
        hGrad.addColorStop(0.0, 'rgba(255, 215, 110, 0)');
        hGrad.addColorStop(0.18, 'rgba(254, 232, 145, 0.22)');
        hGrad.addColorStop(0.38, 'rgba(255, 250, 214, 0.72)');
        hGrad.addColorStop(0.5, 'rgba(255, 255, 248, 1.0)');
        hGrad.addColorStop(0.62, 'rgba(255, 250, 214, 0.72)');
        hGrad.addColorStop(0.82, 'rgba(254, 232, 145, 0.22)');
        hGrad.addColorStop(1.0, 'rgba(255, 215, 110, 0)');
      } else if (sh.tone === 'gold') {
        hGrad.addColorStop(0.0, 'rgba(245, 158, 11, 0)');
        hGrad.addColorStop(0.22, 'rgba(251, 191, 36, 0.26)');
        hGrad.addColorStop(0.5, 'rgba(254, 243, 199, 0.88)');
        hGrad.addColorStop(0.78, 'rgba(251, 191, 36, 0.26)');
        hGrad.addColorStop(1.0, 'rgba(245, 158, 11, 0)');
      } else {
        hGrad.addColorStop(0.0, 'rgba(217, 119, 6, 0)');
        hGrad.addColorStop(0.26, 'rgba(245, 158, 11, 0.25)');
        hGrad.addColorStop(0.5, 'rgba(253, 224, 71, 0.75)');
        hGrad.addColorStop(0.74, 'rgba(245, 158, 11, 0.25)');
        hGrad.addColorStop(1.0, 'rgba(217, 119, 6, 0)');
      }

      ctx.globalAlpha = alpha;
      ctx.fillStyle = hGrad;
      ctx.beginPath();
      ctx.moveTo(-tw * 0.5, topY);
      ctx.lineTo(tw * 0.5, topY);
      ctx.lineTo(bw * 0.5, b.cellSize * 0.22);
      ctx.lineTo(-bw * 0.5, b.cellSize * 0.22);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 3. Grounded Elliptical Bounce Glow / Caustics directly beneath the corner disc
    const baseR = b.cellSize * (1.7 + b.bonusLevel * 0.3 + dropEased * 0.6);
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.scale(1.15, 0.82);
    ctx.globalAlpha = 0.88 * envelope;
    ctx.drawImage(this.sprites.bounce, -baseR, -baseR, baseR * 2, baseR * 2);
    const coreR = baseR * 0.55;
    ctx.globalAlpha = 0.96 * envelope * dropEased;
    ctx.drawImage(this.sprites.whiteHot, -coreR, -coreR, coreR * 2, coreR * 2);
    ctx.restore();

    // 4. Anamorphic Horizontal Lens Flare during impact peak
    if (prog > 0.04 && prog < 0.56) {
      const flareEnv = Math.sin(((prog - 0.04) / 0.52) * Math.PI);
      const flareHalfW = b.cellSize * (3.1 + b.bonusLevel * 0.9) * (0.6 + flareEnv * 0.5);
      const flareH = b.cellSize * 0.24;
      const fGrad = ctx.createLinearGradient(b.x - flareHalfW, b.y, b.x + flareHalfW, b.y);
      fGrad.addColorStop(0.0, 'rgba(255, 232, 160, 0)');
      fGrad.addColorStop(0.32, 'rgba(255, 240, 185, 0.28)');
      fGrad.addColorStop(0.5, 'rgba(255, 255, 250, 0.95)');
      fGrad.addColorStop(0.68, 'rgba(255, 240, 185, 0.28)');
      fGrad.addColorStop(1.0, 'rgba(255, 232, 160, 0)');
      ctx.globalAlpha = flareEnv * 0.85;
      ctx.fillStyle = fGrad;
      ctx.fillRect(b.x - flareHalfW, b.y - flareH * 0.5, flareHalfW * 2, flareH);
    }

    // 5. Tyndall Dust Motes sparkling inside the descending light beam
    const dustSpr = this.sprites.ember;
    for (let d = 0; d < b.dust.length; d += 1) {
      const m = b.dust[d];
      const twinkle = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(t * m.twinkleFreq + m.phase), 2);
      const alpha = envelope * twinkle * 0.92;
      if (alpha <= 0.03) continue;
      const r = m.size * (2.4 + twinkle * 1.4);
      ctx.globalAlpha = alpha;
      ctx.drawImage(dustSpr, m.x - r * 0.5, m.y - r * 0.5, r, r);
    }
  }

  render() {
    const ctx = this.ctx;
    if (!ctx || !this.sprites) return;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    // Layer 0: Volumetric Heavenly Light Beams (includes contrast veil + god rays + dust motes)
    for (let i = 0; i < this.beams.length; i += 1) {
      this.renderHeavenlyBeam(ctx, this.beams[i]);
    }

    // Layer 1a: Upper smoke wisps (normal blending so glowing core stays vibrant)
    if (this.smoke.length > 0) {
      ctx.globalCompositeOperation = 'source-over';
      const spr = this.sprites.smoke;
      for (let i = 0; i < this.smoke.length; i += 1) {
        const s = this.smoke[i];
        const prog = s.age / s.life;
        const size = s.baseSize * (0.9 + prog * 1.45);
        const fadeIn = Math.min(1, prog / 0.18);
        const fadeOut = 1 - prog;
        ctx.globalAlpha = s.alpha * fadeIn * fadeOut * fadeOut;
        ctx.drawImage(spr, s.x - size * 0.5, s.y - size * 0.5, size, size);
      }
    }

    // Layer 1b: Board Bounce Glow & Ignition Flash (additive)
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < this.flashes.length; i += 1) {
      const fl = this.flashes[i];
      const prog = fl.age / fl.life;
      const eased = 1 - Math.pow(1 - prog, 2.5);
      const r = fl.startRadius + (fl.endRadius - fl.startRadius) * eased;
      const fade = Math.pow(1 - prog, 1.8);
      ctx.globalAlpha = fl.alpha * fade;
      ctx.drawImage(this.sprites.bounce, fl.x - r, fl.y - r, r * 2, r * 2);
    }

    // Edge Capture: Dual Emerald-Cyan Metallic Runner sweeping both directions along the wall
    for (let i = 0; i < this.edgeSeals.length; i += 1) {
      const es = this.edgeSeals[i];
      const prog = es.age / es.life;
      const travel = 1 - Math.pow(1 - Math.min(1, prog / 0.62), 3);
      const fade = prog < 0.2 ? prog / 0.2 : Math.pow(1 - (prog - 0.2) / 0.8, 1.4);

      const posA = es.originAlong + (es.startMin - es.originAlong) * travel;
      const posB = es.originAlong + (es.startMax - es.originAlong) * travel;

      // Inward metallic sheen wash along the sealed edge
      const washDepth = es.cellSize * 0.62;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      if (es.isHorizontal) {
        const y0 = es.linePos;
        const y1 = es.linePos + es.inwardDir * washDepth;
        const wg = ctx.createLinearGradient(0, y0, 0, y1);
        wg.addColorStop(0.0, `rgba(94, 234, 212, ${(0.5 * fade).toFixed(3)})`);
        wg.addColorStop(0.35, `rgba(45, 212, 191, ${(0.18 * fade).toFixed(3)})`);
        wg.addColorStop(1.0, 'rgba(20, 184, 166, 0)');
        ctx.fillStyle = wg;
        const minY = Math.min(y0, y1);
        ctx.fillRect(posA, minY, posB - posA, washDepth);

        // Razor-sharp glowing border line
        ctx.globalAlpha = fade * 0.96;
        ctx.strokeStyle = '#5eead4';
        ctx.lineWidth = 4.5 * (1 - prog * 0.45);
        ctx.beginPath();
        ctx.moveTo(posA, es.linePos);
        ctx.lineTo(posB, es.linePos);
        ctx.stroke();

        ctx.strokeStyle = '#ecfeff';
        ctx.lineWidth = 2.0 * (1 - prog * 0.45);
        ctx.beginPath();
        ctx.moveTo(posA, es.linePos);
        ctx.lineTo(posB, es.linePos);
        ctx.stroke();

        // Twin comet spark heads at both ends
        const headR = es.cellSize * 0.56 * (1 - prog * 0.35);
        ctx.globalAlpha = fade;
        ctx.drawImage(this.sprites.cyanSpark, posA - headR * 0.5, es.linePos - headR * 0.5, headR, headR);
        ctx.drawImage(this.sprites.cyanSpark, posB - headR * 0.5, es.linePos - headR * 0.5, headR, headR);
      } else {
        const x0 = es.linePos;
        const x1 = es.linePos + es.inwardDir * washDepth;
        const wg = ctx.createLinearGradient(x0, 0, x1, 0);
        wg.addColorStop(0.0, `rgba(94, 234, 212, ${(0.5 * fade).toFixed(3)})`);
        wg.addColorStop(0.35, `rgba(45, 212, 191, ${(0.18 * fade).toFixed(3)})`);
        wg.addColorStop(1.0, 'rgba(20, 184, 166, 0)');
        ctx.fillStyle = wg;
        const minX = Math.min(x0, x1);
        ctx.fillRect(minX, posA, washDepth, posB - posA);

        ctx.globalAlpha = fade * 0.96;
        ctx.strokeStyle = '#5eead4';
        ctx.lineWidth = 4.5 * (1 - prog * 0.45);
        ctx.beginPath();
        ctx.moveTo(es.linePos, posA);
        ctx.lineTo(es.linePos, posB);
        ctx.stroke();

        ctx.strokeStyle = '#ecfeff';
        ctx.lineWidth = 2.0 * (1 - prog * 0.45);
        ctx.beginPath();
        ctx.moveTo(es.linePos, posA);
        ctx.lineTo(es.linePos, posB);
        ctx.stroke();

        const headR = es.cellSize * 0.56 * (1 - prog * 0.35);
        ctx.globalAlpha = fade;
        ctx.drawImage(this.sprites.cyanSpark, es.linePos - headR * 0.5, posA - headR * 0.5, headR, headR);
        ctx.drawImage(this.sprites.cyanSpark, es.linePos - headR * 0.5, posB - headR * 0.5, headR, headR);
      }

      // Drifting crystalline sparks peeling inward off the sealed wall
      for (let s = 0; s < es.sparks.length; s += 1) {
        const sp = es.sparks[s];
        const targetAlong = sp.sideDir < 0 ? posA : posB;
        const along = es.originAlong + (targetAlong - es.originAlong) * sp.alongFrac;
        const inward = es.inwardDir * (sp.inwardOffset * prog + sp.speed * es.age * 0.4);
        const sx = es.isHorizontal ? along : es.linePos + inward;
        const sy = es.isHorizontal ? es.linePos + inward : along;
        const twinkle = 0.5 + 0.5 * Math.sin(this.elapsed * 18 + sp.phase);
        const sr = sp.size * (3.0 - prog * 1.1);
        ctx.globalAlpha = fade * twinkle * 0.85;
        ctx.drawImage(this.sprites.cyanSpark, sx - sr * 0.5, sy - sr * 0.5, sr, sr);
      }
      ctx.restore();
    }

    // 4-Edge Burning Cell Perimeter Glow (keeps disc interior crisp & readable)
    for (let i = 0; i < this.rimGlows.length; i += 1) {
      const rg = this.rimGlows[i];
      const prog = rg.age / rg.life;
      const env = prog < 0.16 ? prog / 0.16 : Math.pow(1 - (prog - 0.16) / 0.84, 1.4);
      const half = rg.cellSize * 0.465;
      const left = rg.x - half;
      const top = rg.y - half;
      const side = half * 2;

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      // Outer warm orange glow border
      ctx.globalAlpha = env * (rg.isMega ? 0.88 : 0.68);
      ctx.strokeStyle = rg.isMega ? '#f97316' : '#ea580c';
      ctx.lineWidth = rg.isMega ? 5.5 : 3.8;
      ctx.strokeRect(left, top, side, side);

      // Sharp white-hot inner flame seam
      ctx.globalAlpha = env * (rg.isMega ? 0.96 : 0.78);
      ctx.strokeStyle = rg.isMega ? '#fffbeb' : '#fde047';
      ctx.lineWidth = rg.isMega ? 2.2 : 1.5;
      ctx.strokeRect(left, top, side, side);
      ctx.restore();
    }

    // Multi-axis luminous sweep streaks
    if (this.sweeps.length > 0) {
      ctx.lineCap = 'round';
      for (let i = 0; i < this.sweeps.length; i += 1) {
        const sw = this.sweeps[i];
        const prog = sw.age / sw.life;
        const head = Math.min(1, Math.pow(prog / 0.72, 0.7));
        const tail = Math.max(0, (prog - 0.18) / 0.82);
        const sx = sw.x0 + (sw.x1 - sw.x0) * tail;
        const sy = sw.y0 + (sw.y1 - sw.y0) * tail;
        const ex = sw.x0 + (sw.x1 - sw.x0) * head;
        const ey = sw.y0 + (sw.y1 - sw.y0) * head;
        const alpha = Math.sin(Math.min(1, prog) * Math.PI) * 0.88;
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = Math.max(1.5, sw.cellSize * 0.09 * (1 - prog * 0.5));
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
        ctx.stroke();

        const glowR = sw.cellSize * 0.42 * (1 - prog * 0.4);
        ctx.globalAlpha = alpha * 0.9;
        ctx.drawImage(this.sprites.whiteHot, ex - glowR * 0.5, ey - glowR * 0.5, glowR, glowR);
      }
    }

    // Shockwave rings (corner beam)
    if (this.rings.length > 0) {
      for (let i = 0; i < this.rings.length; i += 1) {
        const rg = this.rings[i];
        if (rg.age < 0) continue;
        const prog = rg.age / rg.life;
        const eased = 1 - Math.pow(1 - prog, 3);
        const r = rg.startRadius + (rg.endRadius - rg.startRadius) * eased;
        const alpha = (1 - prog) * 0.65;
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = rg.color || (prog < 0.35 ? '#fef08a' : '#f97316');
        ctx.lineWidth = Math.max(1.2, 4.2 * (1 - prog));
        ctx.beginPath();
        ctx.arc(rg.x, rg.y, r, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Layer 2 & 3: Turbulent Shallow Rim Flame Body with Blackbody Temperature Curve (additive)
    const { whiteHot, yellow, orange, crimson } = this.sprites;
    for (let i = 0; i < this.flames.length; i += 1) {
      const p = this.flames[i];
      const prog = p.age / p.life;

      let scale;
      if (prog < 0.16) scale = 0.66 + (prog / 0.16) * 0.44;
      else scale = 1.10 * (1 - (prog - 0.16) / 0.84 * 0.72);

      const width = p.baseSize * scale;
      // Shorter, licking tongue silhouette suitable for shallow 4-edge flames
      const stretch = p.shallow
        ? 1.08 + Math.min(0.45, Math.abs(p.vy) / 140) * (1 - prog * 0.3)
        : 1.18 + Math.min(0.95, Math.abs(p.vy) / 260) * (1 - prog * 0.35);
      const height = width * stretch;

      let sprite;
      let alpha;
      if (p.isCore && prog < 0.28) {
        sprite = whiteHot;
        alpha = (1 - prog / 0.28) * 0.92;
      } else if (prog < 0.16) {
        sprite = whiteHot;
        alpha = (prog / 0.16) * 0.88;
      } else if (prog < 0.40) {
        sprite = yellow;
        alpha = 0.86 - ((prog - 0.16) / 0.24) * 0.14;
      } else if (prog < 0.70) {
        sprite = orange;
        alpha = 0.72 - ((prog - 0.40) / 0.30) * 0.22;
      } else {
        sprite = crimson;
        alpha = 0.50 * Math.pow(1 - (prog - 0.70) / 0.30, 1.4);
      }

      if (alpha <= 0.01) continue;
      ctx.globalAlpha = alpha;
      ctx.drawImage(sprite, p.x - width * 0.5, p.y - height * 0.5, width, height);
    }

    // Layer 4: Fast Spiraling Embers & Sparks with Motion Streaks (additive)
    if (this.embers.length > 0) {
      const emberSpr = this.sprites.ember;
      ctx.lineCap = 'round';
      for (let i = 0; i < this.embers.length; i += 1) {
        const e = this.embers[i];
        const prog = e.age / e.life;
        const alpha = Math.pow(1 - prog, 1.25);

        // Motion streak tail
        const dx = e.x - e.prevX;
        const dy = e.y - e.prevY;
        ctx.globalAlpha = alpha * 0.78;
        ctx.strokeStyle = prog < 0.45 ? '#fde047' : '#fb923c';
        ctx.lineWidth = Math.max(0.8, e.size * 0.55);
        ctx.beginPath();
        ctx.moveTo(e.x, e.y);
        ctx.lineTo(e.x - dx * 2.4, e.y - dy * 2.4);
        ctx.stroke();

        // Glowing spark head
        const headSize = e.size * (3.6 - prog * 1.4);
        ctx.globalAlpha = alpha;
        ctx.drawImage(emberSpr, e.x - headSize * 0.5, e.y - headSize * 0.5, headSize, headSize);
      }
    }

    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }
}

/* ==========================================================================
   5.5. Enthusiastic Commentary Voice Player (1-to-1 MP3 Sync)
   ========================================================================== */
class CommentaryVoicePlayer {
  constructor() {
    this.enabled = true;
    this.volume = GAME_DATA.commentaryMeta?.volume ?? 0.92;
    this.audioEl = null;
    this.currentSrc = '';
    this.cache = new Map();
    this.isPlaying = false;
    this.playToken = 0;
    this.finishListeners = new Set();
    this.onStateChange = null;
  }

  emitState() {
    if (typeof this.onStateChange === 'function') {
      try {
        this.onStateChange(this.isPlaying);
      } catch {
        // Ignore callback errors
      }
    }
  }

  ensureAudio() {
    if (!this.audioEl && typeof Audio !== 'undefined') {
      this.audioEl = new Audio();
      this.audioEl.preload = 'auto';
      const handleDone = () => this.markFinished();
      this.audioEl.addEventListener('ended', handleDone);
      this.audioEl.addEventListener('error', handleDone);
    }
    return this.audioEl;
  }

  markFinished() {
    if (!this.isPlaying) return;
    this.isPlaying = false;
    this.emitState();
    const listeners = Array.from(this.finishListeners);
    this.finishListeners.clear();
    listeners.forEach((cb) => {
      try {
        cb();
      } catch {
        // Ignore listener errors
      }
    });
  }

  waitForFinish(callback, maxWaitMs = 8000) {
    if (!this.isPlaying) {
      callback();
      return () => {};
    }
    let settled = false;
    let safetyTimer = null;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(safetyTimer);
      this.finishListeners.delete(done);
      callback();
    };
    this.finishListeners.add(done);
    safetyTimer = setTimeout(done, maxWaitMs);
    return () => {
      if (settled) return;
      settled = true;
      clearTimeout(safetyTimer);
      this.finishListeners.delete(done);
    };
  }

  setEnabled(flag) {
    this.enabled = Boolean(flag);
    if (!this.enabled) this.stop(true);
  }

  stop(notify = false) {
    this.playToken += 1;
    if (this.audioEl) {
      try {
        this.audioEl.pause();
        this.audioEl.currentTime = 0;
      } catch {
        // Ignore media reset errors
      }
    }
    if (notify) {
      this.markFinished();
    } else {
      const wasPlaying = this.isPlaying;
      this.isPlaying = false;
      this.finishListeners.clear();
      if (wasPlaying) this.emitState();
    }
  }

  play(audioPath) {
    if (!this.enabled || !audioPath) {
      this.stop(true);
      return;
    }
    const audioEl = this.ensureAudio();
    if (!audioEl) {
      this.stop(true);
      return;
    }

    this.stop(false);
    const token = this.playToken;
    this.isPlaying = true;
    this.emitState();
    this.currentSrc = audioPath;
    audioEl.src = audioPath;
    audioEl.volume = this.volume;

    // Warm the browser HTTP/SW cache silently for snappy repeat playback
    if (!this.cache.has(audioPath)) {
      this.cache.set(audioPath, true);
    }

    const playPromise = audioEl.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        // If autoplay is blocked or file fails, mark done immediately so CPU never stalls
        if (this.playToken === token) {
          this.markFinished();
        }
      });
    }
  }
}

/* ==========================================================================
   5.6. Adaptive Stadium Crowd Engine (Real Layered Human Voice MP3s)
   - No continuous pink/white noise bed (zero static / sandstorm hiss)
   - Expresses match voltage (opening → early → mid → endgame → climax → finish)
     through dynamic volume, brightness, and frequency scaling of real cheers
   - Sidechain ducking smoothly dips active cheers under the announcer voice
   ========================================================================== */
class CrowdAudioEngine {
  constructor(soundEngine = null) {
    this.soundEngine = soundEngine;
    this.enabled = true;
    this.ctx = null;
    this.initialized = false;
    this.ducking = false;
    this.currentStage = 'opening';
    this.stageBoost = 1;
    this.masterGain = null;
    this.duckGain = null;
    this.compressor = null;
    this.buffers = new Map();
    this.loadingPromises = new Map();
    this.activeSources = new Set();
  }

  setEnabled(flag) {
    this.enabled = Boolean(flag);
    if (!this.masterGain || !this.ctx) return;
    const now = this.ctx.currentTime;
    const target = this.enabled ? GAME_DATA.crowd.masterVolume : 0.0001;
    this.masterGain.gain.setTargetAtTime(target, now, 0.12);
    if (!this.enabled) {
      this.activeSources.forEach((src) => {
        try { src.stop(); } catch {}
      });
      this.activeSources.clear();
    } else {
      this.ensureContext();
    }
  }

  ensureContext() {
    if (!this.enabled) return null;
    if (this.soundEngine) {
      this.soundEngine.unlock();
      if (this.soundEngine.ctx && this.ctx !== this.soundEngine.ctx) {
        this.ctx = this.soundEngine.ctx;
        this.initialized = false;
      }
    }
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try {
        this.ctx = new AC();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.initialized && this.ctx.state !== 'closed') {
      this.setupGraph();
    }
    return this.ctx;
  }

  setupGraph() {
    const ctx = this.ctx;
    const cfg = GAME_DATA.crowd;
    this.initialized = true;

    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.setValueAtTime(-12, ctx.currentTime);
    this.compressor.knee.setValueAtTime(14, ctx.currentTime);
    this.compressor.ratio.setValueAtTime(3.5, ctx.currentTime);
    this.compressor.attack.setValueAtTime(0.008, ctx.currentTime);
    this.compressor.release.setValueAtTime(0.18, ctx.currentTime);

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.enabled ? cfg.masterVolume : 0.0001;

    this.duckGain = ctx.createGain();
    this.duckGain.gain.value = this.ducking ? cfg.duckRatio : 1.0;

    this.duckGain.connect(this.compressor);
    this.compressor.connect(this.masterGain);
    this.masterGain.connect(ctx.destination);

    // Preload all real human crowd MP3 clips in parallel
    this.preloadAll();
  }

  preloadAll() {
    const samples = GAME_DATA.crowd.samples || {};
    Object.keys(samples).forEach((key) => {
      this.loadSample(key).catch(() => {});
    });
  }

  loadSample(key) {
    if (this.buffers.has(key)) return Promise.resolve(this.buffers.get(key));
    if (this.loadingPromises.has(key)) return this.loadingPromises.get(key);
    const url = (GAME_DATA.crowd.samples || {})[key];
    if (!url || !this.ctx) return Promise.resolve(null);

    const ctx = this.ctx;
    const promise = fetch(url)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((arr) => (arr ? ctx.decodeAudioData(arr) : null))
      .then((decoded) => {
        if (decoded) this.buffers.set(key, decoded);
        this.loadingPromises.delete(key);
        return decoded;
      })
      .catch(() => {
        this.loadingPromises.delete(key);
        return null;
      });
    this.loadingPromises.set(key, promise);
    return promise;
  }

  setDucking(isSpeaking) {
    this.ducking = Boolean(isSpeaking);
    if (!this.duckGain || !this.ctx) return;
    const cfg = GAME_DATA.crowd;
    const now = this.ctx.currentTime;
    if (this.ducking) {
      this.duckGain.gain.setTargetAtTime(cfg.duckRatio, now, cfg.duckAttackSec);
    } else {
      this.duckGain.gain.setTargetAtTime(1.0, now, cfg.duckReleaseSec);
    }
  }

  setStage(stageId, boost = 1) {
    this.currentStage = stageId;
    this.stageBoost = boost;
  }

  updateStageFromBoard(counts, moveCount, gameOver) {
    const cfg = GAME_DATA.crowd;
    const diff = Math.abs(counts.black - counts.white);
    const isClose = !gameOver && moveCount >= 12 && diff <= cfg.closeBattleDiff;
    const boost = isClose ? cfg.closeBattleBoost : 1.0;

    let stage = 'mid';
    if (gameOver) stage = 'finish';
    else if (moveCount === 0) stage = 'opening';
    else if (counts.empty <= 4) stage = 'climax';
    else if (counts.empty <= GAME_DATA.fx.endgameThresholdEmpty) stage = 'endgame';
    else if (moveCount <= 12) stage = 'early';

    this.setStage(stage, boost);
  }

  playReaction(presetId, options = {}) {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.initialized) return;

    const preset = GAME_DATA.crowd.reactions[presetId];
    if (!preset) return;

    const run = () => {
      if (!this.enabled || !this.ctx || this.ctx !== ctx) return;
      if (this.buffers.has(preset.sample)) {
        this.triggerSample(preset, this.buffers.get(preset.sample), options);
      } else {
        this.loadSample(preset.sample).then((buf) => {
          if (buf && this.enabled && this.ctx === ctx && ctx.state === 'running') {
            this.triggerSample(preset, buf, options);
          }
        });
      }
    };

    if (ctx.state === 'suspended') {
      ctx.resume().then(run).catch(() => {});
      return;
    }
    run();
  }

  triggerSample(preset, buffer, options = {}) {
    const ctx = this.ctx;
    if (!ctx || !this.duckGain || !buffer) return;

    const stage = GAME_DATA.crowd.stages[this.currentStage] || GAME_DATA.crowd.stages.mid;
    const intensity = Math.max(0.5, Math.min(1.45, options.intensity ?? 1.0));
    const panBias = Math.max(-0.55, Math.min(0.55, options.panX ?? 0));

    // Scale cheer energy dynamically with match phase + close-battle boost
    const stageGain = (stage.gainScale ?? 1.0) * this.stageBoost;
    const targetGain = Math.min(1.35, preset.gain * intensity * (preset.ignoreStage ? 1.0 : stageGain));
    const rateJitter = (0.94 + Math.random() * 0.12);
    const rate = Math.max(0.68, Math.min(1.22, (preset.rate ?? 1.0) * rateJitter));
    const cutoff = Math.min(4600, Math.max(950, (preset.cutoffHz ?? 3400) * (preset.ignoreStage ? 1.0 : (stage.cutoffScale ?? 1.0))));

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.setValueAtTime(rate, ctx.currentTime);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, ctx.currentTime);
    filter.Q.value = 0.65;

    const gain = ctx.createGain();
    const now = ctx.currentTime;
    const playDur = preset.maxDur ? Math.min(buffer.duration / rate, preset.maxDur) : buffer.duration / rate;
    const fadeIn = preset.fadeIn ?? 0.04;
    const fadeOut = Math.min(playDur * 0.45, preset.fadeOut ?? 0.42);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(targetGain, now + fadeIn);
    gain.gain.setValueAtTime(targetGain, now + Math.max(fadeIn, playDur - fadeOut));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + playDur);

    src.connect(filter);
    filter.connect(gain);
    if (typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.setValueAtTime(panBias * 0.55, now);
      gain.connect(p);
      p.connect(this.duckGain);
    } else {
      gain.connect(this.duckGain);
    }

    this.activeSources.add(src);
    src.onended = () => {
      this.activeSources.delete(src);
      try {
        src.disconnect();
        filter.disconnect();
        gain.disconnect();
      } catch {}
    };

    const offset = preset.offset ?? 0;
    src.start(now, Math.min(Math.max(0, offset), buffer.duration * 0.5), playDur + 0.05);
  }
}

/* ==========================================================================
   6. Main Game Controller
   ========================================================================== */
class ReversiApp {
  constructor() {
    this.sound = new SoundEngine();
    this.voice = new CommentaryVoicePlayer();
    this.crowd = new CrowdAudioEngine(this.sound);
    this.voice.onStateChange = (speaking) => this.crowd.setDucking(speaking);

    this.settings = {
      ...GAME_DATA.defaultSettings,
      ...safeReadJSON(GAME_DATA.app.settingsKey, GAME_DATA.defaultSettings),
    };
    this.sound.setEnabled(this.settings.soundEnabled);
    this.voice.setEnabled(this.settings.voiceEnabled !== false);
    this.crowd.setEnabled(Boolean(this.settings.crowdEnabled));

    this.stats = mergeStats(safeReadJSON(GAME_DATA.app.statsKey, GAME_DATA.defaultStats));

    // Game state
    this.board = createInitialBoard();
    this.turn = BLACK;
    this.lastMove = null; // { row, col, player }
    this.history = []; // snapshots for Undo
    this.moveLog = []; // [{ player, coord, flips }]
    this.gameOver = false;
    this.resultRecorded = false;
    this.isNewRecord = false;
    this.undoAvailable = false; // CPU対戦時のみ1手前まで戻せるフラグ
    this.endgameTriggered = false;
    this.lastCommentaryId = '';
    this.recentCommentaryIds = [];
    this.commentaryBags = new Map();
    const initialEntry = GAME_DATA.commentary.opening[0];
    this.commentary = {
      id: initialEntry.id,
      text: initialEntry.text,
      audio: initialEntry.audio,
      tone: initialEntry.tone,
      seq: 0,
    };
    this.renderedCommentarySeq = -1;

    // Transient UI state
    this.pendingMove = null; // { row, col, flips, selectedAt }
    this.lastPlacedCell = null; // for drop animation
    this.lastFlippedSet = new Map(); // "r,c" -> delayMs
    this.isCpuThinking = false;
    this.isPassing = false;
    this.cpuTimerId = null;
    this.passTimerId = null;
    this.voiceWaitCancel = null;
    this.fxTimerIds = [];
    this.resetStatsArmed = false;
    this.resetStatsTimerId = null;

    // PWA state
    this.deferredInstallPrompt = null;
    this.swRegistration = null;
    this.swReloading = false;

    // DOM cache
    this.cells = [];
    this.el = this.queryElements();

    this.init();
  }

  queryElements() {
    const id = (name) => document.getElementById(name);
    return {
      metaTheme: id('meta-theme-color'),
      offlineBanner: id('offline-banner'),
      appTitle: id('app-title'),
      btnInstall: id('btn-install'),
      btnSound: id('btn-sound'),
      soundIconSlot: id('sound-icon-slot'),
      btnRules: id('btn-rules'),
      btnSettings: id('btn-settings'),

      boardStage: document.querySelector('.board-stage'),
      mobileScoreboard: document.querySelector('.mobile-scoreboard'),
      boardFrame: id('board-frame'),
      boardGrid: id('board-grid'),
      fxBoardLayer: id('fx-board-layer'),
      fxFlameCanvas: id('fx-flame-canvas'),
      fxScreenLayer: id('fx-screen-layer'),
      passBanner: id('pass-banner'),

      mScoreBlackBox: id('m-score-black-box'),
      mScoreWhiteBox: id('m-score-white-box'),
      mLabelBlack: id('m-label-black'),
      mLabelWhite: id('m-label-white'),
      mScoreBlack: id('m-score-black'),
      mScoreWhite: id('m-score-white'),
      mTurnText: id('m-turn-text'),
      mRatioBlack: id('m-ratio-black'),
      mRatioWhite: id('m-ratio-white'),
      thumbBar: id('thumb-bar'),
      mStatusText: id('m-status-text'),
      mActionPlay: id('m-action-play'),
      mBtnConfirm: id('m-btn-confirm'),
      mBtnCancel: id('m-btn-cancel'),
      mBtnUndo: id('m-btn-undo'),
      mBtnNextGame: id('m-btn-next-game'),

      dMoveCount: id('d-move-count'),
      dScoreBlackBox: id('d-score-black-box'),
      dScoreWhiteBox: id('d-score-white-box'),
      dLabelBlack: id('d-label-black'),
      dLabelWhite: id('d-label-white'),
      dTurnBlack: id('d-turn-black'),
      dTurnWhite: id('d-turn-white'),
      dScoreBlack: id('d-score-black'),
      dScoreWhite: id('d-score-white'),
      dRatioBlack: id('d-ratio-black'),
      dRatioWhite: id('d-ratio-white'),
      dTurnSummary: id('d-turn-summary'),
      dLegalCount: id('d-legal-count'),
      dConfirmBox: id('d-confirm-box'),
      dStatusText: id('d-status-text'),
      dActionPlay: id('d-action-play'),
      dBtnConfirm: id('d-btn-confirm'),
      dBtnCancel: id('d-btn-cancel'),
      dBtnUndo: id('d-btn-undo'),
      dBtnNextGame: id('d-btn-next-game'),

      btnNewGame: id('btn-new-game'),
      modeSegmented: id('mode-segmented'),
      cpuLevelGroup: id('cpu-level-group'),
      levelSegmented: id('level-segmented'),
      humanColorGroup: id('human-color-group'),
      colorBlackBtn: id('color-black-btn'),
      colorWhiteBtn: id('color-white-btn'),

      statsSummary: id('stats-summary'),

      modalSettings: id('modal-settings'),
      themeGrid: id('theme-grid'),
      toggleHints: id('toggle-hints'),
      toggleFlipRow: id('toggle-flip-row'),
      toggleFlipCount: id('toggle-flip-count'),
      toggleSound: id('toggle-sound'),
      toggleVoice: id('toggle-voice'),
      toggleCrowd: id('toggle-crowd'),
      toggleAnimations: id('toggle-animations'),
      btnResetStats: id('btn-reset-stats'),
      btnCheckUpdate: id('btn-check-update'),

      modalRules: id('modal-rules'),
      ruleList: id('rule-list'),

      modalResult: id('modal-result'),
      resultHeadline: id('result-headline'),
      resultSub: id('result-sub'),
      resLabelBlack: id('res-label-black'),
      resLabelWhite: id('res-label-white'),
      resScoreBlack: id('res-score-black'),
      resScoreWhite: id('res-score-white'),
      btnPlayAgain: id('btn-play-again'),

      modalIosInstall: id('modal-ios-install'),
      toastContainer: id('toast-container'),
    };
  }

  init() {
    this.el.appTitle.textContent = GAME_DATA.app.title;
    generateMemoryAppleTouchIcon();

    this.buildBoardGrid();
    this.fireFx = new FireEffectEngine(this.el.fxFlameCanvas, this.el.boardGrid);
    this.buildStaticControls();
    this.applyTheme(this.settings.themeId);

    this.restoreGameState();
    this.bindEvents();
    this.setupPWA();
    this.setupNetworkStatus();
    this.renderAll();
    this.setupResponsiveBoardSizing();

    // If restored state is waiting on CPU's turn, schedule it cleanly
    this.maybeTriggerCpuTurn();
  }

  setupResponsiveBoardSizing() {
    this._boardSizeRaf = 0;
    const schedule = () => {
      if (this._boardSizeRaf) return;
      this._boardSizeRaf = requestAnimationFrame(() => {
        this._boardSizeRaf = 0;
        this.updateResponsiveBoardSize();
      });
    };

    if (typeof ResizeObserver === 'function') {
      this._boardResizeObserver = new ResizeObserver(schedule);
      if (this.el.boardStage) this._boardResizeObserver.observe(this.el.boardStage);
      if (this.el.mobileScoreboard) this._boardResizeObserver.observe(this.el.mobileScoreboard);
      if (this.el.thumbBar) this._boardResizeObserver.observe(this.el.thumbBar);
    }

    window.addEventListener('resize', schedule, { passive: true });
    window.addEventListener('orientationchange', schedule, { passive: true });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', schedule, { passive: true });
    }

    this.updateResponsiveBoardSize();
  }

  updateResponsiveBoardSize() {
    const stage = this.el.boardStage;
    const frame = this.el.boardFrame;
    if (!stage || !frame) return;

    const availW = stage.clientWidth;
    const availH = stage.clientHeight;
    if (availW <= 0 || availH <= 0) return;

    const stageStyle = window.getComputedStyle(stage);
    const gap = parseFloat(stageStyle.rowGap || stageStyle.gap || '8') || 0;

    let maxH = availH;
    const sb = this.el.mobileScoreboard;
    if (sb && window.getComputedStyle(sb).display !== 'none') {
      maxH -= sb.offsetHeight + gap;
    }
    const tb = this.el.thumbBar;
    if (tb && window.getComputedStyle(tb).display !== 'none') {
      maxH -= tb.offsetHeight + gap;
    }

    // Exact largest square that fills the available width or height with zero overflow
    const size = Math.floor(Math.max(180, Math.min(availW, maxH)));
    frame.style.setProperty('--board-size', `${size}px`);
    this.fireFx?.resize?.();
  }

  buildBoardGrid() {
    this.el.boardGrid.innerHTML = '';
    this.cells = [];

    for (let r = 0; r < SIZE; r += 1) {
      const rowArr = [];
      for (let c = 0; c < SIZE; c += 1) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cell';
        btn.dataset.row = String(r);
        btn.dataset.col = String(c);
        btn.setAttribute('role', 'gridcell');
        btn.setAttribute('aria-label', `${formatCoord(r, c)} マス`);
        btn.addEventListener('click', () => this.handleCellTap(r, c));

        // Add subtle classic star points at grid intersections
        if (r === 2 && c === 2) btn.appendChild(this.makeStarDot('pos-tl'));
        if (r === 2 && c === 5) btn.appendChild(this.makeStarDot('pos-tr'));
        if (r === 5 && c === 2) btn.appendChild(this.makeStarDot('pos-bl'));
        if (r === 5 && c === 5) btn.appendChild(this.makeStarDot('pos-br'));

        this.el.boardGrid.appendChild(btn);
        rowArr.push(btn);
      }
      this.cells.push(rowArr);
    }
  }

  makeStarDot(posClass) {
    const dot = document.createElement('span');
    dot.className = `star-dot ${posClass}`;
    dot.setAttribute('aria-hidden', 'true');
    return dot;
  }

  buildStaticControls() {
    // Mode segmented
    this.el.modeSegmented.innerHTML = '';
    GAME_DATA.modes.forEach((mode) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn';
      btn.dataset.mode = mode.id;
      btn.textContent = mode.label;
      btn.addEventListener('click', () => this.changeMode(mode.id));
      this.el.modeSegmented.appendChild(btn);
    });

    // CPU levels segmented
    this.el.levelSegmented.innerHTML = '';
    GAME_DATA.cpuLevels.forEach((lvl) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn';
      btn.dataset.level = lvl.id;
      btn.textContent = lvl.label;
      btn.addEventListener('click', () => this.changeCpuLevel(lvl.id));
      this.el.levelSegmented.appendChild(btn);
    });

    // Theme picker
    this.el.themeGrid.innerHTML = '';
    GAME_DATA.themes.forEach((theme) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'theme-btn';
      btn.dataset.theme = theme.id;
      const swatch = document.createElement('span');
      swatch.className = 'theme-swatch';
      swatch.style.background = theme.swatch;
      const label = document.createElement('span');
      label.textContent = theme.name;
      btn.appendChild(swatch);
      btn.appendChild(label);
      btn.addEventListener('click', () => {
        this.settings.themeId = theme.id;
        this.applyTheme(theme.id);
        this.saveSettings();
        this.renderSettings();
      });
      this.el.themeGrid.appendChild(btn);
    });

    // Rule notes
    this.el.ruleList.innerHTML = '';
    GAME_DATA.ruleNotes.forEach((note) => {
      const item = document.createElement('div');
      item.className = 'rule-item';
      const h4 = document.createElement('h4');
      h4.textContent = note.title;
      const p = document.createElement('p');
      p.textContent = note.body;
      item.appendChild(h4);
      item.appendChild(p);
      this.el.ruleList.appendChild(item);
    });
  }

  applyTheme(themeId) {
    const theme = GAME_DATA.themes.find((t) => t.id === themeId) || GAME_DATA.themes[0];
    const root = document.documentElement;
    root.style.setProperty('--board-frame-bg', theme.frameBg);
    root.style.setProperty('--board-frame-border', theme.frameBorder);
    root.style.setProperty('--board-felt-bg', theme.feltBg);
    root.style.setProperty('--board-cell-bg', theme.cellBg);
    root.style.setProperty('--board-cell-hover', theme.cellHoverBg);
    root.style.setProperty('--board-line', theme.lineColor);
    root.style.setProperty('--board-coord', theme.coordColor);
    root.style.setProperty('--board-dot', theme.dotColor);
    root.style.setProperty('--board-star', theme.starColor);
    if (this.el.metaTheme) {
      this.el.metaTheme.setAttribute('content', theme.themeColorMeta);
    }
  }

  bindEvents() {
    // Unlock Web Audio (both disc SFX and stadium crowd) on user interaction
    const unlockAudio = () => {
      if (!this.sound.ctx || this.sound.ctx.state !== 'running') {
        this.sound.unlock();
      }
      if (this.crowd.enabled && (!this.crowd.initialized || !this.crowd.ctx || this.crowd.ctx.state !== 'running')) {
        this.crowd.ensureContext();
      }
    };
    window.addEventListener('pointerdown', unlockAudio, { passive: true });
    window.addEventListener('keydown', unlockAudio, { passive: true });

    // Confirm / Cancel buttons (both mobile & desktop)
    [this.el.mBtnConfirm, this.el.dBtnConfirm].forEach((btn) =>
      btn.addEventListener('click', () => this.confirmPendingMove())
    );
    [this.el.mBtnCancel, this.el.dBtnCancel].forEach((btn) =>
      btn.addEventListener('click', () => this.cancelPendingMove(true))
    );

    // Undo & New Game (New Game lives inside Settings modal)
    [this.el.mBtnUndo, this.el.dBtnUndo].forEach((btn) =>
      btn.addEventListener('click', () => this.undoMove())
    );
    [this.el.mBtnNextGame, this.el.dBtnNextGame].forEach((btn) =>
      btn.addEventListener('click', () => this.startNewGame(true))
    );
    this.el.btnNewGame.addEventListener('click', () => {
      this.closeModal(this.el.modalSettings);
      this.startNewGame(true);
    });

    // Human color choice
    [this.el.colorBlackBtn, this.el.colorWhiteBtn].forEach((btn) =>
      btn.addEventListener('click', () => {
        const chosen = Number(btn.dataset.color);
        if (chosen === this.settings.humanColor) return;
        this.settings.humanColor = chosen;
        this.saveSettings();
        this.startNewGame(false);
        this.showToast(chosen === BLACK ? '黒（先手）で開始します' : '白（後手）で開始します');
      })
    );

    // Header actions
    this.el.btnSound.addEventListener('click', () => this.toggleSound());
    this.el.btnRules.addEventListener('click', () => this.openModal(this.el.modalRules));
    this.el.btnSettings.addEventListener('click', () => {
      this.resetStatsArmed = false;
      this.el.btnResetStats.textContent = '戦績データをリセット';
      this.renderSettings();
      this.openModal(this.el.modalSettings);
    });

    // Settings switches
    this.el.toggleHints.addEventListener('click', () => this.toggleHints());
    this.el.toggleFlipCount.addEventListener('click', () => {
      if (!this.settings.showHints) return;
      this.settings.showFlipCount = !this.settings.showFlipCount;
      this.saveSettings();
      this.renderBoard();
      this.renderSettings();
    });
    this.el.toggleSound.addEventListener('click', () => this.toggleSound());
    this.el.toggleVoice.addEventListener('click', () => this.toggleVoice());
    this.el.toggleCrowd.addEventListener('click', () => this.toggleCrowd());
    this.el.toggleAnimations.addEventListener('click', () => this.toggleAnimations());

    // Two-tap safe stats reset (no window.confirm)
    this.el.btnResetStats.addEventListener('click', () => {
      if (!this.resetStatsArmed) {
        this.resetStatsArmed = true;
        this.el.btnResetStats.textContent = 'もう一度押すと完全削除';
        clearTimeout(this.resetStatsTimerId);
        this.resetStatsTimerId = setTimeout(() => {
          this.resetStatsArmed = false;
          this.el.btnResetStats.textContent = '戦績データをリセット';
        }, 3500);
        return;
      }
      this.stats = structuredClone(GAME_DATA.defaultStats);
      this.saveStats();
      this.resetStatsArmed = false;
      this.el.btnResetStats.textContent = '戦績データをリセット';
      this.renderStats();
      this.showToast('戦績データをリセットしました');
    });

    this.el.btnCheckUpdate.addEventListener('click', () => this.checkForUpdates(true));
    this.el.btnPlayAgain.addEventListener('click', () => {
      this.closeModal(this.el.modalResult);
      this.startNewGame(false);
    });

    // Modal close handlers
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = document.getElementById(btn.dataset.closeModal);
        if (target) this.closeModal(target);
      });
    });

    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) this.closeModal(backdrop);
      });
    });

    // Keyboard shortcuts (Escape cancels selection / closes modal, arrows move cell focus)
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const openModal = document.querySelector('.modal-backdrop:not([hidden])');
        if (openModal) {
          this.closeModal(openModal);
          return;
        }
        if (this.pendingMove) {
          this.cancelPendingMove(true);
        }
        return;
      }

      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        const active = document.activeElement;
        if (active && active.classList.contains('cell')) {
          e.preventDefault();
          const r = Number(active.dataset.row);
          const c = Number(active.dataset.col);
          let nr = r;
          let nc = c;
          if (e.key === 'ArrowUp') nr = Math.max(0, r - 1);
          if (e.key === 'ArrowDown') nr = Math.min(SIZE - 1, r + 1);
          if (e.key === 'ArrowLeft') nc = Math.max(0, c - 1);
          if (e.key === 'ArrowRight') nc = Math.min(SIZE - 1, c + 1);
          this.cells[nr][nc].focus();
        }
      }
    });
  }

  /* ========================================================================
     7. 2-Tap Placement Core Flow
     ======================================================================== */
  isHumanTurn() {
    if (this.gameOver || this.isPassing || this.isCpuThinking) return false;
    if (this.settings.mode === 'pvp') return true;
    return this.turn === this.settings.humanColor;
  }

  handleCellTap(row, col) {
    if (!this.isHumanTurn()) return;

    const legalMoves = getLegalMoves(this.board, this.turn);
    const move = legalMoves.find((m) => m.row === row && m.col === col);

    // Tapping an invalid / occupied square cancels any active 1st-tap selection safely
    if (!move) {
      if (this.pendingMove) {
        this.cancelPendingMove(true);
      }
      return;
    }

    // 2nd Tap on the SAME pending cell -> Confirm placement!
    if (
      this.pendingMove &&
      this.pendingMove.row === row &&
      this.pendingMove.col === col
    ) {
      if (Date.now() - this.pendingMove.selectedAt < GAME_DATA.app.confirmDebounceMs) {
        return;
      }
      this.confirmPendingMove();
      return;
    }

    // 1st Tap (or switching to another legal cell) -> Preview selection!
    this.pendingMove = {
      row: move.row,
      col: move.col,
      flips: move.flips,
      selectedAt: Date.now(),
    };
    this.sound.select();
    this.renderBoard();
    this.renderConfirmControls();
  }

  confirmPendingMove() {
    if (!this.pendingMove || !this.isHumanTurn()) return;
    const { row, col, flips } = this.pendingMove;
    this.pendingMove = null;
    this.executeMove(row, col, this.turn, flips);
  }

  cancelPendingMove(withSound = false) {
    if (!this.pendingMove) return;
    this.pendingMove = null;
    if (withSound) this.sound.cancel();
    this.renderBoard();
    this.renderConfirmControls();
  }

  executeMove(row, col, player, flips) {
    // Save snapshot for Undo
    this.history.push({
      board: cloneBoard(this.board),
      turn: this.turn,
      lastMove: this.lastMove ? { ...this.lastMove } : null,
      moveLog: this.moveLog.map((m) => ({ ...m })),
    });

    const prevCounts = countDiscs(this.board);
    this.board = applyMove(this.board, row, col, player, flips);
    this.lastMove = { row, col, player };
    this.moveLog.push({ player, coord: formatCoord(row, col), flips: flips.length });

    // CPU対戦時、自分の手番を1回打つと「一手もどす」が使えるようになる
    if (this.settings.mode === 'cpu' && player === this.settings.humanColor) {
      this.undoAvailable = true;
    }

    // Prepare staggered flip animations synced with realistic audio cascade
    this.lastPlacedCell = `${row},${col}`;
    this.lastFlippedSet = new Map();
    const sortedFlips = flips
      .slice()
      .sort((a, b) => {
        const da = Math.hypot(a[0] - row, a[1] - col);
        const db = Math.hypot(b[0] - row, b[1] - col);
        return da - db;
      });

    this.sound.place(col);

    // Determine next turn / pass / game over
    const nextPlayer = opponentOf(player);
    const nextMoves = getLegalMoves(this.board, nextPlayer);
    const currentMoves = getLegalMoves(this.board, player);
    const counts = countDiscs(this.board);

    const hasBigFx = this.triggerMoveEffects(row, col, sortedFlips, {
      player,
      prevCounts,
      nextCounts: counts,
    });

    sortedFlips.forEach(([fr, fc], idx) => {
      const delayMs = Math.min(idx * 44, 300);
      this.lastFlippedSet.set(`${fr},${fc}`, delayMs);
      // Slight acoustic velocity attenuation for large cascades so it feels natural
      const vel = Math.max(0.62, 0.96 - idx * 0.04);
      this.sound.flip(fc, (delayMs + 115) / 1000, vel);
    });

    const isCorner = (row === 0 || row === SIZE - 1) && (col === 0 || col === SIZE - 1);
    const isEdge = !isCorner && (row === 0 || row === SIZE - 1 || col === 0 || col === SIZE - 1);
    const prevLeader = prevCounts.black > prevCounts.white ? BLACK : prevCounts.white > prevCounts.black ? WHITE : 0;
    const nextLeader = counts.black > counts.white ? BLACK : counts.white > counts.black ? WHITE : 0;
    const isLeadChange = prevLeader !== 0 && nextLeader !== 0 && prevLeader !== nextLeader;
    const crossedEndgame =
      prevCounts.empty > GAME_DATA.fx.endgameThresholdEmpty &&
      counts.empty <= GAME_DATA.fx.endgameThresholdEmpty;
    const panX = ((col / (SIZE - 1)) - 0.5) * 0.9;

    // 観客ボルテージ更新（対局進行＋接戦度合いに応じて連続変化）
    this.crowd.updateStageFromBoard(
      counts,
      this.moveLog.length,
      counts.empty === 0 || (nextMoves.length === 0 && currentMoves.length === 0)
    );

    if (counts.empty === 0 || (nextMoves.length === 0 && currentMoves.length === 0)) {
      this.turn = nextPlayer;
      this.gameOver = true;
      this.pendingMove = null;
      this.updateCommentary({ type: 'gameover', counts });
      this.recordGameResult();
      this.playFinishCrowd(counts);
      this.saveGameState();
      this.renderAll();
      setTimeout(() => this.showResultModal(), hasBigFx ? 980 : 520);
      return;
    }

    if (nextMoves.length === 0) {
      // Opponent must pass -> keep turn after showing brief pass notice
      this.turn = player;
      this.isPassing = true;
      this.updateCommentary({
        type: 'pass',
        row,
        col,
        player,
        flipCount: sortedFlips.length,
        prevCounts,
        nextCounts: counts,
      });
      this.saveGameState();
      this.renderAll();
      this.showPassBanner(GAME_DATA.messages.passBanner(playerInfo(nextPlayer).name));
      this.spawnPassRipple();
      this.sound.pass();
      this.crowd.playReaction('passGasp', { panX });

      clearTimeout(this.passTimerId);
      this.passTimerId = setTimeout(() => {
        this.isPassing = false;
        this.hidePassBanner();
        this.renderAll();
        this.maybeTriggerCpuTurn();
      }, GAME_DATA.app.passDelayMs);
      return;
    }

    // 盤面イベントに応じた観客リアクション（試合開始・終了・角・大量返し・大逆転・パス・終盤突入のみに限定）
    const cheerMinFlips = GAME_DATA.crowd.cheerMinFlips ?? 4;
    const isDramaticLeadChange =
      isLeadChange && (this.moveLog.length >= 12 || Math.abs(prevCounts.black - prevCounts.white) >= 4);

    if (isCorner) {
      const owned = this.countCornersOwned(player);
      this.crowd.playReaction('cornerRoar', { panX, intensity: Math.min(1.38, 1 + (owned - 1) * 0.14) });
    } else if (sortedFlips.length >= GAME_DATA.fx.bigFlameMinFlips) {
      this.crowd.playReaction('megaFlipRoar', {
        panX,
        intensity: Math.min(1.32, 1 + (sortedFlips.length - GAME_DATA.fx.bigFlameMinFlips) * 0.08),
      });
    } else if (isDramaticLeadChange) {
      this.crowd.playReaction('leadChangeRoar', { panX });
    } else if (crossedEndgame) {
      this.crowd.playReaction('endgameSwell', { panX: 0 });
    } else if (sortedFlips.length >= cheerMinFlips) {
      this.crowd.playReaction('bigFlipCheer', {
        panX,
        intensity: sortedFlips.length >= 4 ? 1.08 : 0.96,
      });
    }

    this.updateCommentary({
      type: 'move',
      row,
      col,
      player,
      flipCount: sortedFlips.length,
      prevCounts,
      nextCounts: counts,
    });
    this.turn = nextPlayer;
    this.saveGameState();
    this.renderAll();
    this.maybeTriggerCpuTurn();
  }

  maybeTriggerCpuTurn() {
    clearTimeout(this.cpuTimerId);
    this.cpuTimerId = null;
    if (this.voiceWaitCancel) {
      this.voiceWaitCancel();
      this.voiceWaitCancel = null;
    }
    if (this.gameOver || this.isPassing) return;
    if (this.settings.mode !== 'cpu') return;
    if (this.turn === this.settings.humanColor) return;

    this.isCpuThinking = true;
    this.renderScoreAndTurn();
    this.renderConfirmControls();

    const executeCpuMove = () => {
      this.cpuTimerId = null;
      this.isCpuThinking = false;
      if (this.gameOver || this.settings.mode !== 'cpu' || this.isPassing) return;
      if (this.turn === this.settings.humanColor) return;
      const move = chooseCpuMove(this.board, this.turn, this.settings.cpuLevel);
      if (move) {
        this.executeMove(move.row, move.col, this.turn, move.flips);
      } else {
        this.renderAll();
      }
    };

    // プレイヤー側の実況音声が再生中の場合は、終了後 0.5 秒待ってからCPUが着手する
    if (this.voice && this.voice.isPlaying) {
      const afterVoiceMs = GAME_DATA.commentaryMeta?.cpuAfterVoiceDelayMs ?? 500;
      this.voiceWaitCancel = this.voice.waitForFinish(() => {
        this.voiceWaitCancel = null;
        if (this.gameOver || this.settings.mode !== 'cpu' || this.isPassing) return;
        this.cpuTimerId = setTimeout(executeCpuMove, afterVoiceMs);
      });
      return;
    }

    const cfg = GAME_DATA.cpuLevels.find((l) => l.id === this.settings.cpuLevel) || GAME_DATA.cpuLevels[1];
    this.cpuTimerId = setTimeout(executeCpuMove, cfg.thinkDelayMs);
  }

  undoMove() {
    // 二人対戦時は使用不可。CPU対戦時のみ一手前まで戻せる
    if (this.settings.mode !== 'cpu') return;
    if (!this.undoAvailable || this.history.length === 0 || this.gameOver || this.isPassing) return;

    this.clearTimers();
    this.isCpuThinking = false;
    this.isPassing = false;
    this.hidePassBanner();
    this.pendingMove = null;
    this.lastPlacedCell = null;
    this.lastFlippedSet.clear();

    // Rewind until it's the human player's previous turn (usually 2 plies)
    let snapshot = this.history.pop();
    while (snapshot && snapshot.turn !== this.settings.humanColor && this.history.length > 0) {
      snapshot = this.history.pop();
    }
    if (!snapshot || snapshot.turn !== this.settings.humanColor) {
      this.undoAvailable = false;
      this.saveGameState();
      this.renderAll();
      return;
    }

    this.board = snapshot.board;
    this.turn = snapshot.turn;
    this.lastMove = snapshot.lastMove;
    this.moveLog = snapshot.moveLog;
    this.undoAvailable = false; // 戻せるのは一手前まで

    this.gameOver = false;
    this.sound.cancel();
    this.endgameTriggered = countDiscs(this.board).empty <= GAME_DATA.fx.endgameThresholdEmpty;
    this.crowd.updateStageFromBoard(countDiscs(this.board), this.moveLog.length, false);
    this.updateCommentary({ type: 'undo' });
    this.saveGameState();
    this.renderAll();
    this.showToast('一手前に戻しました');
  }

  startNewGame(announce = false) {
    this.clearTimers();
    this.board = createInitialBoard();
    this.turn = BLACK;
    this.lastMove = null;
    this.history = [];
    this.moveLog = [];
    this.gameOver = false;
    this.resultRecorded = false;
    this.isNewRecord = false;
    this.undoAvailable = false;
    this.endgameTriggered = false;
    this.pendingMove = null;
    this.lastPlacedCell = null;
    this.lastFlippedSet.clear();
    this.isCpuThinking = false;
    this.isPassing = false;
    this.hidePassBanner();
    this.clearEffects();
    this.closeModal(this.el.modalResult);
    this.updateCommentary({ type: 'opening', silent: !announce });
    this.crowd.setStage('opening', 1.0);
    if (announce) {
      this.crowd.playReaction('openingCheer', { panX: 0 });
    }

    this.saveGameState();
    this.renderAll();
    if (announce) this.showToast('新しい対局を開始しました');
    this.maybeTriggerCpuTurn();
  }

  clearTimers() {
    clearTimeout(this.cpuTimerId);
    clearTimeout(this.passTimerId);
    this.cpuTimerId = null;
    this.passTimerId = null;
    if (this.voiceWaitCancel) {
      this.voiceWaitCancel();
      this.voiceWaitCancel = null;
    }
  }

  changeMode(modeId) {
    if (this.settings.mode === modeId) return;
    this.settings.mode = modeId;
    this.saveSettings();
    this.startNewGame(false);
    const label = GAME_DATA.modes.find((m) => m.id === modeId)?.label || modeId;
    this.showToast(`${label}に切り替えました`);
  }

  changeCpuLevel(levelId) {
    if (this.settings.cpuLevel === levelId) return;
    this.settings.cpuLevel = levelId;
    this.saveSettings();
    this.renderModeAndSettings();
    this.renderStats();
    const label = GAME_DATA.cpuLevels.find((l) => l.id === levelId)?.label || levelId;
    this.showToast(`CPUの強さを「${label}」に変更しました`);
  }

  toggleHints() {
    this.settings.showHints = !this.settings.showHints;
    this.saveSettings();
    this.renderBoard();
    this.renderSettings();
  }

  toggleSound() {
    this.settings.soundEnabled = !this.settings.soundEnabled;
    this.sound.setEnabled(this.settings.soundEnabled);
    if (this.settings.soundEnabled) this.sound.select();
    this.saveSettings();
    this.renderSoundIcon();
    this.renderSettings();
  }

  toggleVoice() {
    this.settings.voiceEnabled = this.settings.voiceEnabled === false;
    this.voice.setEnabled(this.settings.voiceEnabled);
    if (this.settings.voiceEnabled && this.commentary?.audio) {
      this.voice.play(this.commentary.audio);
    }
    this.saveSettings();
    this.renderSettings();
  }

  toggleCrowd() {
    this.settings.crowdEnabled = !this.settings.crowdEnabled;
    this.crowd.setEnabled(this.settings.crowdEnabled);
    if (this.settings.crowdEnabled) {
      this.crowd.updateStageFromBoard(countDiscs(this.board), this.moveLog.length, this.gameOver);
      this.crowd.playReaction('openingCheer', { panX: 0, intensity: 0.85 });
    }
    this.saveSettings();
    this.renderSettings();
  }

  playFinishCrowd(counts) {
    if (counts.black === counts.white) {
      this.crowd.playReaction('finishDraw', { panX: 0 });
      return;
    }
    if (this.settings.mode === 'cpu') {
      const humanScore = this.settings.humanColor === BLACK ? counts.black : counts.white;
      const cpuScore = this.settings.humanColor === BLACK ? counts.white : counts.black;
      this.crowd.playReaction(humanScore > cpuScore ? 'finishWin' : 'finishLoss', { panX: 0 });
    } else {
      this.crowd.playReaction('finishWin', { panX: 0 });
    }
  }

  toggleAnimations() {
    this.settings.animationsEnabled = !this.settings.animationsEnabled;
    if (!this.settings.animationsEnabled) {
      this.clearEffects();
    } else if (this.settings.soundEnabled) {
      this.sound.select();
    }
    this.saveSettings();
    this.renderSettings();
  }

  recordGameResult() {
    if (this.resultRecorded) return;
    this.resultRecorded = true;
    this.isNewRecord = false;

    const { black, white } = countDiscs(this.board);
    if (this.settings.mode === 'cpu') {
      const bucket = this.stats.cpu[this.settings.cpuLevel] || this.stats.cpu.normal;
      const humanScore = this.settings.humanColor === BLACK ? black : white;
      const cpuScore = this.settings.humanColor === BLACK ? white : black;
      const diff = humanScore - cpuScore;

      if (diff > 0) {
        bucket.wins += 1;
        this.stats.currentStreak += 1;
        if (this.stats.currentStreak > this.stats.bestStreak) {
          this.stats.bestStreak = this.stats.currentStreak;
        }
        if (diff > this.stats.bestDiff) {
          this.stats.bestDiff = diff;
          this.isNewRecord = true;
        }
        this.sound.win();
      } else if (diff < 0) {
        bucket.losses += 1;
        this.stats.currentStreak = 0;
        this.sound.lose();
      } else {
        bucket.draws += 1;
        this.sound.draw();
      }
      this.saveStats();
    } else {
      // 2人対戦では戦績を記録せず、終了音のみ再生
      if (black === white) this.sound.draw();
      else this.sound.win();
    }
  }

  /* ========================================================================
     8. Persistence Helpers
     ======================================================================== */
  saveSettings() {
    safeWriteJSON(GAME_DATA.app.settingsKey, this.settings);
  }

  saveStats() {
    safeWriteJSON(GAME_DATA.app.statsKey, this.stats);
  }

  saveGameState() {
    safeWriteJSON(GAME_DATA.app.storageKey, {
      board: this.board,
      turn: this.turn,
      lastMove: this.lastMove,
      history: this.history.slice(-64),
      moveLog: this.moveLog.slice(-64),
      gameOver: this.gameOver,
      resultRecorded: this.resultRecorded,
      undoAvailable: this.undoAvailable,
      mode: this.settings.mode,
      humanColor: this.settings.humanColor,
    });
  }

  restoreGameState() {
    const saved = safeReadJSON(GAME_DATA.app.storageKey, null);
    if (!saved || !Array.isArray(saved.board) || saved.board.length !== SIZE) return;
    if (saved.board.some((row) => !Array.isArray(row) || row.length !== SIZE)) return;

    this.board = saved.board;
    this.turn = saved.turn === WHITE ? WHITE : BLACK;
    this.lastMove = saved.lastMove || null;
    this.history = Array.isArray(saved.history) ? saved.history : [];
    this.moveLog = Array.isArray(saved.moveLog) ? saved.moveLog : [];
    this.gameOver = Boolean(saved.gameOver);
    this.resultRecorded = Boolean(saved.resultRecorded);
    this.undoAvailable = Boolean(saved.undoAvailable && this.settings.mode === 'cpu');
    this.endgameTriggered = countDiscs(this.board).empty <= GAME_DATA.fx.endgameThresholdEmpty;
    this.crowd.updateStageFromBoard(countDiscs(this.board), this.moveLog.length, this.gameOver);
    this.updateCommentary({ type: 'restore', silent: true });
  }

  pickCommentary(categoryKey, list) {
    if (!Array.isArray(list) || list.length === 0) return null;
    if (list.length === 1) return list[0];

    const key = categoryKey || 'default';
    let bag = this.commentaryBags.get(key);
    if (!bag || bag.length === 0) {
      bag = list.slice();
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
      // Avoid immediate repeat across bag refill boundary
      if (bag.length > 1 && bag[bag.length - 1].id === this.lastCommentaryId) {
        [bag[bag.length - 1], bag[0]] = [bag[0], bag[bag.length - 1]];
      }
    }

    let pickIdx = -1;
    for (let i = bag.length - 1; i >= 0; i--) {
      if (!this.recentCommentaryIds.includes(bag[i].id)) {
        pickIdx = i;
        break;
      }
    }
    if (pickIdx === -1) {
      for (let i = bag.length - 1; i >= 0; i--) {
        if (bag[i].id !== this.lastCommentaryId) {
          pickIdx = i;
          break;
        }
      }
    }
    if (pickIdx === -1) pickIdx = bag.length - 1;

    const [chosen] = bag.splice(pickIdx, 1);
    this.commentaryBags.set(key, bag);
    return chosen;
  }

  setCommentary(entry, playVoice = true) {
    if (!entry || !entry.text) return;
    this.lastCommentaryId = entry.id;
    this.recentCommentaryIds.push(entry.id);
    if (this.recentCommentaryIds.length > 12) {
      this.recentCommentaryIds.shift();
    }
    this.commentary = {
      id: entry.id,
      text: entry.text,
      audio: entry.audio || '',
      tone: entry.tone || 'normal',
      seq: (this.commentary?.seq || 0) + 1,
    };
    if (playVoice && entry.audio && this.voice) {
      this.voice.play(entry.audio);
    }
  }

  updateCommentary(event) {
    const c = GAME_DATA.commentary;
    const fx = GAME_DATA.fx;
    const shouldSpeak = !event.silent;
    const counts = event.nextCounts || event.counts || countDiscs(this.board);
    const diff = Math.abs(counts.black - counts.white);
    const leaderColor = counts.black > counts.white ? BLACK : counts.white > counts.black ? WHITE : 0;

    if (event.type === 'opening') {
      this.setCommentary(this.pickCommentary('opening', c.opening), shouldSpeak);
      return;
    }

    if (event.type === 'undo') {
      this.setCommentary(this.pickCommentary('undo', c.undo), shouldSpeak);
      return;
    }

    if (event.type === 'gameover' || (event.type === 'restore' && this.gameOver)) {
      if (counts.black > counts.white) {
        this.setCommentary(this.pickCommentary('endBlack', c.gameOver.blackWin), shouldSpeak);
      } else if (counts.white > counts.black) {
        this.setCommentary(this.pickCommentary('endWhite', c.gameOver.whiteWin), shouldSpeak);
      } else {
        this.setCommentary(this.pickCommentary('endDraw', c.gameOver.draw), shouldSpeak);
      }
      return;
    }

    if (event.type === 'pass') {
      this.setCommentary(this.pickCommentary('pass', c.pass), shouldSpeak);
      return;
    }

    if (event.type === 'move') {
      const { row, col, player, flipCount, prevCounts, nextCounts } = event;
      const isCorner = (row === 0 || row === SIZE - 1) && (col === 0 || col === SIZE - 1);
      const isEdge = !isCorner && (row === 0 || row === SIZE - 1 || col === 0 || col === SIZE - 1);
      const prevLeader = prevCounts
        ? prevCounts.black > prevCounts.white
          ? BLACK
          : prevCounts.white > prevCounts.black
            ? WHITE
            : 0
        : 0;
      const nextLeader =
        nextCounts.black > nextCounts.white ? BLACK : nextCounts.white > nextCounts.black ? WHITE : 0;
      const isLeadChange = prevLeader !== 0 && nextLeader !== 0 && prevLeader !== nextLeader;

      if (isCorner) {
        const ownedCorners = this.countCornersOwned(player);
        const multiPool = c.cornerMulti?.[ownedCorners];
        if (Array.isArray(multiPool) && multiPool.length > 0) {
          this.setCommentary(this.pickCommentary(`cornerMulti_${ownedCorners}`, multiPool), shouldSpeak);
        } else if (multiPool && multiPool.text) {
          this.setCommentary(multiPool, shouldSpeak);
        } else {
          this.setCommentary(this.pickCommentary('corner', c.corner), shouldSpeak);
        }
        return;
      }

      if (flipCount >= fx.bigFlameMinFlips) {
        this.setCommentary(this.pickCommentary('megaFlip', c.megaFlip), shouldSpeak);
        return;
      }

      if (isLeadChange) {
        this.setCommentary(this.pickCommentary('leadChange', c.leadChange), shouldSpeak);
        return;
      }

      if (counts.empty <= 4) {
        this.setCommentary(this.pickCommentary('lastMoves', c.lastMoves), shouldSpeak);
        return;
      }

      if (flipCount >= fx.flameMinFlips) {
        this.setCommentary(this.pickCommentary('bigFlip', c.bigFlip), shouldSpeak);
        return;
      }

      if (isEdge) {
        this.setCommentary(this.pickCommentary('edge', c.edge), shouldSpeak);
        return;
      }
    }

    // 状態ベースの判定（復元時・通常進行時）
    const moveCount = this.moveLog.length;
    if (moveCount === 0) {
      this.setCommentary(this.pickCommentary('opening', c.opening), shouldSpeak);
    } else if (counts.empty <= 4) {
      this.setCommentary(this.pickCommentary('lastMoves', c.lastMoves), shouldSpeak);
    } else if (counts.empty <= fx.endgameThresholdEmpty) {
      this.setCommentary(this.pickCommentary('endgame', c.endgame), shouldSpeak);
    } else if (moveCount <= 12) {
      this.setCommentary(this.pickCommentary('early', c.early), shouldSpeak);
    } else if (diff >= 18 && leaderColor === BLACK) {
      this.setCommentary(this.pickCommentary('dominatingBlack', c.dominatingBlack), shouldSpeak);
    } else if (diff >= 18 && leaderColor === WHITE) {
      this.setCommentary(this.pickCommentary('dominatingWhite', c.dominatingWhite), shouldSpeak);
    } else if (diff <= 4) {
      this.setCommentary(this.pickCommentary('closeBattle', c.closeBattle), shouldSpeak);
    } else if (diff >= 8 && leaderColor === BLACK) {
      this.setCommentary(this.pickCommentary('aheadBlack', c.aheadBlack), shouldSpeak);
    } else if (diff >= 8 && leaderColor === WHITE) {
      this.setCommentary(this.pickCommentary('aheadWhite', c.aheadWhite), shouldSpeak);
    } else {
      this.setCommentary(this.pickCommentary('normal', c.normal), shouldSpeak);
    }
  }

  /* ========================================================================
     9. Rendering
     ======================================================================== */
  renderAll() {
    this.renderBoard();
    this.renderScoreAndTurn();
    this.renderConfirmControls();
    this.renderModeAndSettings();
    this.renderStats();
    this.renderSoundIcon();
  }

  renderBoard() {
    const legalMoves = this.isHumanTurn() ? getLegalMoves(this.board, this.turn) : [];
    const legalMap = new Map();
    legalMoves.forEach((m) => legalMap.set(`${m.row},${m.col}`, m));

    const willFlipSet = new Set();
    if (this.pendingMove) {
      this.pendingMove.flips.forEach(([r, c]) => willFlipSet.add(`${r},${c}`));
    }

    for (let r = 0; r < SIZE; r += 1) {
      for (let c = 0; c < SIZE; c += 1) {
        const cellEl = this.cells[r][c];
        const key = `${r},${c}`;
        const val = this.board[r][c];
        const move = legalMap.get(key);
        const isPending = Boolean(this.pendingMove && this.pendingMove.row === r && this.pendingMove.col === c);
        const isWillFlip = willFlipSet.has(key);

        // Preserve any star-dot elements
        Array.from(cellEl.children).forEach((child) => {
          if (!child.classList.contains('star-dot')) {
            child.remove();
          }
        });

        cellEl.classList.toggle('is-legal', Boolean(move));
        cellEl.classList.toggle('is-pending', isPending);
        cellEl.classList.toggle('is-will-flip', isWillFlip);

        const coord = formatCoord(r, c);
        if (val !== EMPTY) {
          const disc = document.createElement('span');
          disc.className = `disc ${val === BLACK ? 'is-black' : 'is-white'}`;
          if (this.lastMove && this.lastMove.row === r && this.lastMove.col === c) {
            disc.classList.add('is-last');
          }
          if (isWillFlip) {
            disc.classList.add('is-will-flip');
          }
          if (this.lastPlacedCell === key) {
            disc.classList.add('anim-place');
          }
          if (this.lastFlippedSet.has(key)) {
            disc.classList.add('anim-flip');
            disc.style.animationDelay = `${this.lastFlippedSet.get(key)}ms`;
          }
          cellEl.appendChild(disc);
          cellEl.setAttribute(
            'aria-label',
            `${coord} ${val === BLACK ? '黒' : '白'}のコマ${isWillFlip ? '（裏返る予定）' : ''}`
          );
        } else if (isPending) {
          const ghost = document.createElement('span');
          ghost.className = `disc is-preview ${this.turn === BLACK ? 'is-black' : 'is-white'}`;
          cellEl.appendChild(ghost);

          const badge = document.createElement('span');
          badge.className = 'pending-tap-badge';
          badge.textContent = 'もう1回';
          cellEl.appendChild(badge);
          cellEl.setAttribute(
            'aria-label',
            `${coord} 仮選択中。もう一度タップで置いて${this.pendingMove.flips.length}枚裏返します`
          );
        } else if (move && this.settings.showHints) {
          if (this.settings.showFlipCount) {
            const count = document.createElement('span');
            count.className = 'hint-count';
            count.textContent = String(move.flips.length);
            cellEl.appendChild(count);
          } else {
            const dot = document.createElement('span');
            dot.className = 'hint-dot';
            cellEl.appendChild(dot);
          }
          cellEl.setAttribute('aria-label', `${coord} 置けるマス（${move.flips.length}枚裏返せる）`);
        } else {
          cellEl.setAttribute('aria-label', `${coord} 空きマス`);
        }
      }
    }

    // Clear one-shot animation markers after next render pass
    this.lastPlacedCell = null;
    this.lastFlippedSet.clear();
  }

  getSideLabels() {
    if (this.settings.mode === 'pvp') {
      return { black: '黒（先手）', white: '白（後手）' };
    }
    if (this.settings.humanColor === BLACK) {
      return { black: 'あなた（黒）', white: 'CPU（白）' };
    }
    return { black: 'CPU（黒）', white: 'あなた（白）' };
  }

  renderScoreAndTurn() {
    const { black, white } = countDiscs(this.board);
    const total = Math.max(1, black + white);
    const blackPct = (black / total) * 100;
    const whitePct = 100 - blackPct;
    const labels = this.getSideLabels();

    this.el.mLabelBlack.textContent = labels.black;
    this.el.mLabelWhite.textContent = labels.white;
    this.el.dLabelBlack.textContent = labels.black;
    this.el.dLabelWhite.textContent = labels.white;

    this.el.mScoreBlack.textContent = String(black);
    this.el.mScoreWhite.textContent = String(white);
    this.el.dScoreBlack.textContent = String(black);
    this.el.dScoreWhite.textContent = String(white);

    const hasBothSides = black > 0 && white > 0;
    this.el.mRatioBlack.style.width = `${blackPct}%`;
    this.el.mRatioWhite.style.width = `${whitePct}%`;
    this.el.mRatioWhite.style.borderLeftWidth = hasBothSides ? '' : '0';
    this.el.dRatioBlack.style.width = `${blackPct}%`;
    this.el.dRatioWhite.style.width = `${whitePct}%`;
    this.el.dRatioWhite.style.borderLeftWidth = hasBothSides ? '' : '0';

    const isBlackTurn = !this.gameOver && this.turn === BLACK;
    const isWhiteTurn = !this.gameOver && this.turn === WHITE;

    this.el.mScoreBlackBox.classList.toggle('is-active', isBlackTurn);
    this.el.mScoreWhiteBox.classList.toggle('is-active', isWhiteTurn);
    this.el.dScoreBlackBox.classList.toggle('is-active', isBlackTurn);
    this.el.dScoreWhiteBox.classList.toggle('is-active', isWhiteTurn);
    this.el.dTurnBlack.hidden = !isBlackTurn;
    this.el.dTurnWhite.hidden = !isWhiteTurn;

    this.el.dMoveCount.textContent = `${this.moveLog.length}手目`;

    const legalCount = this.gameOver ? 0 : getLegalMoves(this.board, this.turn).length;
    this.el.dLegalCount.textContent = this.gameOver ? '対局終了' : `置けるマス ${legalCount}`;

    let turnLabel = '';
    if (this.gameOver) {
      if (black > white) turnLabel = '黒の勝ち';
      else if (white > black) turnLabel = '白の勝ち';
      else turnLabel = '引き分け';
    } else if (this.isCpuThinking) {
      turnLabel = GAME_DATA.messages.cpuThinking;
    } else {
      turnLabel = playerInfo(this.turn).turnLabel;
    }

    this.el.mTurnText.textContent = turnLabel;
    this.el.mTurnText.classList.toggle('is-thinking', this.isCpuThinking);
    this.el.dTurnSummary.textContent = this.gameOver ? `結果: ${turnLabel}` : `${turnLabel}です`;
  }

  renderConfirmControls() {
    const hasPending = Boolean(this.pendingMove);
    const isGameOver = this.gameOver;
    this.el.thumbBar.classList.toggle('has-pending', hasPending);
    this.el.dConfirmBox.classList.toggle('has-pending', hasPending);

    // 対局終了後は「ここに置く／とり消す／一手もどす」を「次の対局へ」ボタンに切り替える
    this.el.mActionPlay.hidden = isGameOver;
    this.el.dActionPlay.hidden = isGameOver;
    this.el.mBtnNextGame.hidden = !isGameOver;
    this.el.dBtnNextGame.hidden = !isGameOver;
    this.el.mBtnNextGame.textContent = GAME_DATA.messages.nextGameButton;
    this.el.dBtnNextGame.textContent = GAME_DATA.messages.nextGameButton;

    // 常に同じ位置に配置してレイアウト揺れを防ぐ
    this.el.mBtnConfirm.disabled = !hasPending;
    this.el.dBtnConfirm.disabled = !hasPending;
    this.el.mBtnCancel.disabled = !hasPending;
    this.el.dBtnCancel.disabled = !hasPending;

    const applyStatusTone = (el, tone, shouldPop) => {
      el.classList.remove('is-commentary-warm', 'is-commentary-hot', 'is-commentary-pass');
      if (tone === 'warm') el.classList.add('is-commentary-warm');
      else if (tone === 'hot') el.classList.add('is-commentary-hot');
      else if (tone === 'pass') el.classList.add('is-commentary-pass');
      if (shouldPop) {
        el.classList.remove('is-pop');
        void el.offsetWidth;
        el.classList.add('is-pop');
      }
    };

    if (hasPending) {
      const count = this.pendingMove.flips.length;
      const msg = GAME_DATA.messages.confirmLabel(count);
      this.el.mStatusText.textContent = msg;
      this.el.dStatusText.textContent = `${msg}（再タップで確定）`;
      applyStatusTone(this.el.mStatusText, 'normal', false);
      applyStatusTone(this.el.dStatusText, 'normal', false);
    } else if (this.gameOver) {
      const summary = this.commentary?.text || '';
      const { black, white } = countDiscs(this.board);
      const fallback = black > white ? `黒 ${black} − 白 ${white} で黒の勝ち` : white > black ? `白 ${white} − 黒 ${black} で白の勝ち` : `${black} 対 ${white} の引き分け`;
      const shouldPop = this.renderedCommentarySeq !== this.commentary.seq;
      this.el.mStatusText.textContent = summary || fallback;
      this.el.dStatusText.textContent = summary || fallback;
      applyStatusTone(this.el.mStatusText, this.commentary.tone, shouldPop);
      applyStatusTone(this.el.dStatusText, this.commentary.tone, shouldPop);
      this.renderedCommentarySeq = this.commentary.seq;
    } else {
      const shouldPop = this.renderedCommentarySeq !== this.commentary.seq;
      const line = this.commentary?.text || GAME_DATA.messages.idlePrompt;
      this.el.mStatusText.textContent = line;
      this.el.dStatusText.textContent = line;
      applyStatusTone(this.el.mStatusText, this.commentary.tone, shouldPop);
      applyStatusTone(this.el.dStatusText, this.commentary.tone, shouldPop);
      this.renderedCommentarySeq = this.commentary.seq;
    }

    // 二人対戦時は「一手もどす」無効、CPU対戦時のみ1手前まで使用可能
    const canUndo =
      this.settings.mode === 'cpu' &&
      this.undoAvailable &&
      this.history.length > 0 &&
      !this.isPassing &&
      !this.gameOver;
    this.el.mBtnUndo.disabled = !canUndo;
    this.el.dBtnUndo.disabled = !canUndo;
    const undoTitle = this.settings.mode === 'cpu' ? '一手前に戻します' : '二人対戦では使用できません';
    this.el.mBtnUndo.title = undoTitle;
    this.el.dBtnUndo.title = undoTitle;
  }

  renderModeAndSettings() {
    this.el.modeSegmented.querySelectorAll('.seg-btn').forEach((btn) => {
      const active = btn.dataset.mode === this.settings.mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    const isCpu = this.settings.mode === 'cpu';
    this.el.cpuLevelGroup.hidden = !isCpu;
    this.el.humanColorGroup.hidden = !isCpu;

    this.el.levelSegmented.querySelectorAll('.seg-btn').forEach((btn) => {
      const active = btn.dataset.level === this.settings.cpuLevel;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    const blackActive = this.settings.humanColor === BLACK;
    this.el.colorBlackBtn.classList.toggle('is-active', blackActive);
    this.el.colorWhiteBtn.classList.toggle('is-active', !blackActive);
    this.el.colorBlackBtn.setAttribute('aria-selected', String(blackActive));
    this.el.colorWhiteBtn.setAttribute('aria-selected', String(!blackActive));
  }

  renderSettings() {
    this.el.themeGrid.querySelectorAll('.theme-btn').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.theme === this.settings.themeId);
    });
    this.el.toggleHints.setAttribute('aria-checked', String(this.settings.showHints));
    this.el.toggleFlipCount.setAttribute('aria-checked', String(this.settings.showFlipCount));
    this.el.toggleFlipRow.classList.toggle('is-disabled', !this.settings.showHints);
    this.el.toggleSound.setAttribute('aria-checked', String(this.settings.soundEnabled));
    if (this.el.toggleVoice) {
      this.el.toggleVoice.setAttribute('aria-checked', String(this.settings.voiceEnabled !== false));
    }
    if (this.el.toggleCrowd) {
      this.el.toggleCrowd.setAttribute('aria-checked', String(Boolean(this.settings.crowdEnabled)));
    }
    if (this.el.toggleAnimations) {
      this.el.toggleAnimations.setAttribute('aria-checked', String(Boolean(this.settings.animationsEnabled)));
    }
    this.renderModeAndSettings();
    this.renderStats();
  }

  renderStats() {
    this.el.statsSummary.innerHTML = '';

    const addRow = (label, valueHtml) => {
      const row = document.createElement('div');
      row.className = 'stats-row';
      const k = document.createElement('span');
      k.className = 'stats-key';
      k.textContent = label;
      const v = document.createElement('span');
      v.className = 'stats-val';
      v.innerHTML = valueHtml;
      row.appendChild(k);
      row.appendChild(v);
      this.el.statsSummary.appendChild(row);
    };

    GAME_DATA.cpuLevels.forEach((lvl) => {
      const bucket = this.stats.cpu[lvl.id] || { wins: 0, losses: 0, draws: 0 };
      addRow(
        lvl.label,
        `${bucket.wins}勝<span class="stats-sep">·</span>${bucket.draws}分<span class="stats-sep">·</span>${bucket.losses}敗`
      );
    });
    addRow('最高連勝', `${this.stats.bestStreak}連勝`);
    addRow('最大スコア差', this.stats.bestDiff > 0 ? `+${this.stats.bestDiff}枚` : '—');
  }

  renderSoundIcon() {
    const onSvg = `
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
        <path d="M15.5 8.5a5 5 0 0 1 0 7" />
        <path d="M18.8 5.2a9.5 9.5 0 0 1 0 13.6" />
      </svg>`;
    const offSvg = `
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
        <line x1="22" y1="9" x2="16" y2="15" />
        <line x1="16" y1="9" x2="22" y2="15" />
      </svg>`;
    this.el.soundIconSlot.innerHTML = this.settings.soundEnabled ? onSvg : offSvg;
    this.el.btnSound.setAttribute('aria-pressed', String(this.settings.soundEnabled));
  }

  /* ========================================================================
     10. Modals, Banner & Toast
     ======================================================================== */
  openModal(modalEl) {
    modalEl.hidden = false;
  }

  closeModal(modalEl) {
    modalEl.hidden = true;
  }

  showResultModal() {
    const { black, white } = countDiscs(this.board);
    const labels = this.getSideLabels();
    this.el.resLabelBlack.textContent = labels.black;
    this.el.resLabelWhite.textContent = labels.white;
    this.el.resScoreBlack.textContent = String(black);
    this.el.resScoreWhite.textContent = String(white);

    let outcomeType = 'draw';
    let headline = '引き分け';
    if (this.settings.mode === 'cpu') {
      const human = this.settings.humanColor === BLACK ? black : white;
      const cpu = this.settings.humanColor === BLACK ? white : black;
      if (human > cpu) {
        headline = `あなたの勝ち（+${human - cpu}枚）`;
        outcomeType = 'player';
      } else if (cpu > human) {
        headline = `CPUの勝ち（−${cpu - human}枚）`;
        outcomeType = 'cpu';
      }
    } else if (black > white) {
      headline = `黒の勝ち（+${black - white}枚）`;
      outcomeType = 'pvp';
    } else if (white > black) {
      headline = `白の勝ち（+${white - black}枚）`;
      outcomeType = 'pvp';
    }
    this.el.resultHeadline.textContent = headline;

    if (this.isNewRecord) {
      this.el.resultSub.textContent = '自己ベストのスコア差を更新しました';
      this.el.resultSub.hidden = false;
    } else {
      this.el.resultSub.hidden = true;
    }

    this.openModal(this.el.modalResult);

    if (
      this.settings.animationsEnabled &&
      this.settings.mode === 'cpu' &&
      (outcomeType === 'player' || outcomeType === 'cpu')
    ) {
      this.triggerVictoryAnimation(outcomeType);
    }
  }

  /* ========================================================================
     10b. Move & Victory Animations (Canvas 2D Fire + CSS/SVG Beams & Victory)
     ======================================================================== */
  scheduleFx(fn, delayMs) {
    const id = setTimeout(() => {
      const idx = this.fxTimerIds.indexOf(id);
      if (idx !== -1) this.fxTimerIds.splice(idx, 1);
      fn();
    }, delayMs);
    this.fxTimerIds.push(id);
  }

  clearEffects() {
    while (this.fxTimerIds.length > 0) {
      clearTimeout(this.fxTimerIds.pop());
    }
    if (this.fireFx) this.fireFx.clear();
    if (this.el.fxBoardLayer) this.el.fxBoardLayer.innerHTML = '';
    if (this.el.fxScreenLayer) this.el.fxScreenLayer.innerHTML = '';
    this.el.boardFrame.classList.remove(
      'anim-shake',
      'anim-shake-mega',
      'anim-lead-pulse',
      'anim-endgame-pulse',
      'anim-pass-pulse'
    );
  }

  countCornersOwned(player) {
    let owned = 0;
    const coords = [
      [0, 0],
      [0, SIZE - 1],
      [SIZE - 1, 0],
      [SIZE - 1, SIZE - 1],
    ];
    for (let i = 0; i < coords.length; i += 1) {
      if (this.board[coords[i][0]][coords[i][1]] === player) owned += 1;
    }
    return owned;
  }

  triggerMoveEffects(row, col, sortedFlips, context = null) {
    // 設定画面でオフ（デフォルトオフ）のときは一切の演出を行わない
    if (!this.settings.animationsEnabled) return false;

    const fx = GAME_DATA.fx;
    const player = context?.player ?? this.turn;
    const prevCounts = context?.prevCounts ?? null;
    const nextCounts = context?.nextCounts ?? null;

    const isCorner = (row === 0 || row === SIZE - 1) && (col === 0 || col === SIZE - 1);
    const isEdge = !isCorner && (row === 0 || row === SIZE - 1 || col === 0 || col === SIZE - 1);
    const flipCount = sortedFlips.length;
    const isMega = flipCount >= fx.bigFlameMinFlips;
    const isFlame = flipCount >= fx.flameMinFlips;

    // 1. Blue glowing cell border on every placed square (no board-wide flash/ripple)
    this.spawnPlacedCellGlow(row, col);

    // 2. Multi-axis simultaneous flip sweep lines (2+ directions)
    if (this.fireFx && this.fireFx.emitAxisSweepsAt(row, col, sortedFlips)) {
      this.scheduleFx(() => this.sound.multiAxisSweep(), 35);
    }

    // 3. Corner volumetric heavenly light beam / Edge dual emerald-cyan wall seal runner
    if (isCorner) {
      const ownedCorners = this.countCornersOwned(player);
      if (this.fireFx) this.fireFx.emitCornerBeamAt(row, col, ownedCorners);
      this.shakeBoard(true);
      this.scheduleFx(() => this.sound.cornerChime(), 60);
    } else if (isEdge) {
      if (this.fireFx) this.fireFx.emitEdgeSealAt(row, col);
      this.scheduleFx(() => this.sound.edgeGlint(), 55);
    }

    // 4. Sequential shallow 4-edge rim flames (3+) / intense white-hot 4-edge flames (5+)
    if (isFlame) {
      this.spawnSequentialFlames(sortedFlips, isMega);
      if (isMega) this.shakeBoard(true);
      else if (!isCorner) this.shakeBoard(false);
      this.scheduleFx(() => this.sound.flameWhoosh(isMega), 70);
    }

    // 5. Score Lead Change / Reversal diagonal energy ribbon
    if (prevCounts && nextCounts) {
      const prevLeader = prevCounts.black > prevCounts.white ? BLACK : prevCounts.white > prevCounts.black ? WHITE : 0;
      const nextLeader = nextCounts.black > nextCounts.white ? BLACK : nextCounts.white > nextCounts.black ? WHITE : 0;
      if (prevLeader !== nextLeader && nextLeader !== 0) {
        const isWarm = this.settings.mode === 'pvp' ? nextLeader === BLACK : nextLeader === this.settings.humanColor;
        this.spawnLeadRibbon(isWarm);
        this.scheduleFx(() => this.sound.leadChange(), 90);
      }

      // 6. Endgame entry tension pulse (crossing into <= 12 empty squares)
      const threshold = fx.endgameThresholdEmpty;
      if (!this.endgameTriggered && prevCounts.empty > threshold && nextCounts.empty <= threshold) {
        this.endgameTriggered = true;
        this.spawnEndgameAura();
        this.scheduleFx(() => this.sound.endgamePulse(), 140);
      }
    }

    return isCorner || isMega;
  }

  pulseBoardFrame(cls, durationMs) {
    this.el.boardFrame.classList.remove(cls);
    void this.el.boardFrame.offsetWidth;
    this.el.boardFrame.classList.add(cls);
    this.scheduleFx(() => this.el.boardFrame.classList.remove(cls), durationMs);
  }

  shakeBoard(mega = false) {
    const cls = mega ? 'anim-shake-mega' : 'anim-shake';
    this.el.boardFrame.classList.remove('anim-shake', 'anim-shake-mega');
    void this.el.boardFrame.offsetWidth;
    this.el.boardFrame.classList.add(cls);
    this.scheduleFx(() => this.el.boardFrame.classList.remove(cls), mega ? 480 : 350);
  }

  spawnSequentialFlames(sortedFlips, isMega) {
    if (!this.fireFx) return;
    const stepMs = isMega ? GAME_DATA.fx.bigFlameStepMs : GAME_DATA.fx.flameStepMs;

    sortedFlips.forEach(([r, c], idx) => {
      const delayMs = idx * stepMs;
      this.scheduleFx(() => {
        this.fireFx.emitCellAt(r, c, isMega);
      }, delayMs);
    });
  }

  spawnPlacedCellGlow(row, col) {
    const anchor = document.createElement('div');
    anchor.className = 'fx-placed-anchor';
    anchor.style.left = `${(col / SIZE) * 100}%`;
    anchor.style.top = `${(row / SIZE) * 100}%`;

    const ring = document.createElement('span');
    ring.className = 'fx-placed-blue-ring';
    anchor.appendChild(ring);

    this.el.fxBoardLayer.appendChild(anchor);
    this.scheduleFx(() => anchor.remove(), GAME_DATA.fx.cellGlowDurationMs + 80);
  }

  spawnLeadRibbon(isWarm = true) {
    const wrap = document.createElement('div');
    wrap.className = 'fx-lead-ribbon-wrap';
    const ribbon = document.createElement('span');
    ribbon.className = `fx-lead-ribbon${isWarm ? '' : ' is-cool'}`;
    wrap.appendChild(ribbon);
    this.el.fxBoardLayer.appendChild(wrap);
    this.pulseBoardFrame('anim-lead-pulse', GAME_DATA.fx.leadChangeDurationMs);
    this.scheduleFx(() => wrap.remove(), GAME_DATA.fx.leadChangeDurationMs + 60);
  }

  spawnEndgameAura() {
    const aura = document.createElement('div');
    aura.className = 'fx-endgame-aura';
    this.el.fxBoardLayer.appendChild(aura);
    this.pulseBoardFrame('anim-endgame-pulse', GAME_DATA.fx.endgamePulseDurationMs);
    this.scheduleFx(() => aura.remove(), GAME_DATA.fx.endgamePulseDurationMs + 60);
  }

  spawnPassRipple() {
    if (!this.settings.animationsEnabled) return;
    const frost = document.createElement('div');
    frost.className = 'fx-pass-frost';
    this.el.fxBoardLayer.appendChild(frost);
    this.pulseBoardFrame('anim-pass-pulse', GAME_DATA.fx.passRippleDurationMs);
    this.scheduleFx(() => frost.remove(), GAME_DATA.fx.passRippleDurationMs + 60);
  }

  triggerVictoryAnimation(outcomeType) {
    const layer = this.el.fxScreenLayer;
    layer.innerHTML = '';

    const aura = document.createElement('div');
    aura.className = `fx-victory-aura${outcomeType === 'cpu' ? ' is-cpu' : ''}`;
    layer.appendChild(aura);

    const starSvg = (color) =>
      `<svg viewBox="0 0 24 24" width="100%" height="100%" fill="${color}"><path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2Z"/></svg>`;

    if (outcomeType === 'player') {
      // Twin golden confetti cannons + twinkle stars when player beats CPU
      const colors = ['#fbbf24', '#f59e0b', '#fef08a', '#34d399', '#ffffff', '#fb923c'];
      const count = GAME_DATA.fx.confettiCount;
      for (let i = 0; i < count; i += 1) {
        const piece = document.createElement('span');
        piece.className = 'fx-confetti';
        const fromLeft = i % 2 === 0;
        piece.style.left = fromLeft ? `${4 + Math.random() * 18}%` : `${78 + Math.random() * 18}%`;
        piece.style.top = `${52 + Math.random() * 20}%`;
        piece.style.setProperty('--w', `${7 + Math.floor(Math.random() * 6)}px`);
        piece.style.setProperty('--h', `${11 + Math.floor(Math.random() * 8)}px`);
        piece.style.setProperty('--c', colors[i % colors.length]);
        const dir = fromLeft ? 1 : -1;
        piece.style.setProperty('--vx', `${(dir * (90 + Math.random() * 260)).toFixed(0)}px`);
        piece.style.setProperty('--peak', `${-(220 + Math.random() * 210).toFixed(0)}px`);
        piece.style.setProperty('--dur', `${2100 + Math.floor(Math.random() * 1000)}ms`);
        piece.style.animationDelay = `${Math.floor(Math.random() * 280)}ms`;
        layer.appendChild(piece);
      }

      for (let s = 0; s < GAME_DATA.fx.sparkleCount; s += 1) {
        const star = document.createElement('span');
        star.className = 'fx-screen-star';
        star.innerHTML = starSvg(s % 2 === 0 ? '#fef08a' : '#ffffff');
        star.style.left = `${10 + Math.random() * 80}%`;
        star.style.top = `${14 + Math.random() * 66}%`;
        star.style.setProperty('--dur', `${1050 + Math.floor(Math.random() * 650)}ms`);
        star.style.animationDelay = `${Math.floor(Math.random() * 650)}ms`;
        layer.appendChild(star);
      }
      setTimeout(() => { layer.innerHTML = ''; }, 3600);
    } else {
      // Dramatic silver-blue falling crystalline shards for CPU victory
      for (let i = 0; i < 28; i += 1) {
        const shard = document.createElement('span');
        shard.className = 'fx-shard';
        shard.style.left = `${Math.random() * 100}%`;
        shard.style.setProperty('--s', `${7 + Math.floor(Math.random() * 9)}px`);
        shard.style.setProperty('--dx', `${((Math.random() - 0.5) * 140).toFixed(0)}px`);
        shard.style.setProperty('--dur', `${2000 + Math.floor(Math.random() * 1200)}ms`);
        shard.style.animationDelay = `${Math.floor(Math.random() * 600)}ms`;
        layer.appendChild(shard);
      }

      for (let s = 0; s < 6; s += 1) {
        const star = document.createElement('span');
        star.className = 'fx-screen-star';
        star.innerHTML = starSvg('#bae6fd');
        star.style.left = `${16 + Math.random() * 68}%`;
        star.style.top = `${12 + Math.random() * 50}%`;
        star.style.setProperty('--dur', `${1300 + Math.floor(Math.random() * 500)}ms`);
        star.style.animationDelay = `${Math.floor(Math.random() * 500)}ms`;
        layer.appendChild(star);
      }
      setTimeout(() => { layer.innerHTML = ''; }, 3900);
    }
  }

  showPassBanner(text) {
    this.el.passBanner.textContent = text;
    this.el.passBanner.hidden = false;
  }

  hidePassBanner() {
    this.el.passBanner.hidden = true;
  }

  showToast(text, duration = 2200) {
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = text;
    this.el.toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 180ms ease';
      setTimeout(() => toast.remove(), 200);
    }, duration);
  }

  /* ========================================================================
     11. PWA Install Prompt, Offline Banner & Clean Cache Auto-Update
     ======================================================================== */
  setupNetworkStatus() {
    const update = () => {
      this.el.offlineBanner.hidden = navigator.onLine;
    };
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    update();
  }

  setupPWA() {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;
    const isIOS = /iphone|ipad|ipod/i.test(window.navigator.userAgent);

    if (!isStandalone && isIOS) {
      this.el.btnInstall.hidden = false;
    }

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredInstallPrompt = e;
      if (!isStandalone) {
        this.el.btnInstall.hidden = false;
      }
    });

    window.addEventListener('appinstalled', () => {
      this.deferredInstallPrompt = null;
      this.el.btnInstall.hidden = true;
      this.showToast('ホーム画面に追加しました');
    });

    this.el.btnInstall.addEventListener('click', async () => {
      if (this.deferredInstallPrompt) {
        this.deferredInstallPrompt.prompt();
        const { outcome } = await this.deferredInstallPrompt.userChoice;
        if (outcome === 'accepted') {
          this.el.btnInstall.hidden = true;
        }
        this.deferredInstallPrompt = null;
      } else if (isIOS) {
        this.openModal(this.el.modalIosInstall);
      }
    });

    // Register Service Worker with forced cache-clean update detection
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker
          .register('./sw.js', { updateViaCache: 'none' })
          .then((reg) => {
            this.swRegistration = reg;
            reg.update().catch(() => {});

            reg.addEventListener('updatefound', () => {
              const installing = reg.installing;
              if (!installing) return;
              installing.addEventListener('statechange', () => {
                if (installing.state === 'installed' && navigator.serviceWorker.controller) {
                  installing.postMessage({ type: 'SKIP_WAITING' });
                }
              });
            });
          })
          .catch(() => {
            // Silently ignore SW registration errors in restricted previews
          });
      });

      navigator.serviceWorker.addEventListener('message', (event) => {
        if (
          event.data &&
          event.data.type === 'SW_UPDATED' &&
          sessionStorage.getItem('reversi_sw_had_controller') === '1'
        ) {
          this.triggerCleanReload();
        }
      });

      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (this.swReloading) return;
        // Avoid reloading on very first SW installation if no prior controller existed
        if (sessionStorage.getItem('reversi_sw_had_controller') === '1') {
          this.triggerCleanReload();
        }
        sessionStorage.setItem('reversi_sw_had_controller', '1');
      });

      if (navigator.serviceWorker.controller) {
        sessionStorage.setItem('reversi_sw_had_controller', '1');
      }

      // Check for GitHub Pages updates whenever user returns to app
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && this.swRegistration) {
          this.swRegistration.update().catch(() => {});
        }
      });
    }
  }

  triggerCleanReload() {
    if (this.swReloading) return;
    this.swReloading = true;
    this.showToast(GAME_DATA.messages.swUpdating, 1600);
    setTimeout(() => {
      window.location.reload();
    }, 900);
  }

  async checkForUpdates(manual = false) {
    if (!('serviceWorker' in navigator)) {
      if (manual) this.showToast('このブラウザはオフライン更新に非対応です');
      return;
    }
    try {
      const reg = this.swRegistration || (await navigator.serviceWorker.getRegistration());
      if (!reg) {
        if (manual) this.showToast(GAME_DATA.messages.swLatest);
        return;
      }
      await reg.update();
      if (reg.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      } else if (manual) {
        this.showToast(GAME_DATA.messages.swLatest);
      }
    } catch {
      if (manual) this.showToast('更新を確認できませんでした（オフラインの可能性）');
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  new ReversiApp();
});
