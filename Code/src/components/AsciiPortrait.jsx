import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw, Maximize2, Minimize2, Eye, Sparkles } from 'lucide-react';
import PORTRAIT_DATA from '../data/portraitData.json';

function AsciiCanvas({ fullscreen = false, replayKey = 0 }) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);

  useEffect(() => {
    const DATA = PORTRAIT_DATA;
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!DATA || !DATA.cells || !container || !canvas) return;

    const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!ctx) return;

    const glowCanvas = document.createElement('canvas');
    const glowCtx = glowCanvas.getContext('2d', { alpha: true });

    // Region identifiers matching portraitData.json
    const R_HAIR = 1;
    const R_FACE = 2;
    const R_EYE_L = 3;
    const R_EYE_R = 4;
    const R_BINDI = 5;
    const R_HAND = 6;
    const R_BODY = 7;

    const COLS = DATA.cols;
    const ROWS = DATA.rows;
    const SRC_W = DATA.srcW;
    const SRC_H = DATA.srcH;
    const CELL_W = SRC_W / COLS;
    const CELL_H = SRC_H / ROWS;
    const RAMP = DATA.ramp;
    const RAMP_LEN = RAMP.length;
    const FALL_GLYPHS = ['.', ':', ',', ';', '-', '~', '+', '*', '!', '?'];
    const LID_SKIN_RAMP = [4, 6, 7, 8, 9, 12, 13, 14, 15];

    const FACE_CX = DATA.faceCenter[0] * SRC_W;
    const FACE_CY = DATA.faceCenter[1] * SRC_H;
    const EYE_MID_X = ((DATA.eyes.left.cx + DATA.eyes.right.cx) * 0.5) * SRC_W;
    const EYE_MID_Y = ((DATA.eyes.left.cy + DATA.eyes.right.cy) * 0.5) * SRC_H;

    // Timeline constants (seconds)
    const PHASE1_END = 5.0;
    const REVEAL_END = 7.0;
    const ZOOM_END = 10.4;

    // Monochrome / cool-silver palette buckets (16 levels, pure black background)
    const BUCKETS = 16;
    const PALETTE = new Array(BUCKETS);
    for (let i = 0; i < BUCKETS; i++) {
      const t = i / (BUCKETS - 1);
      const v = Math.round(32 + t * 223);
      const r = Math.min(255, Math.round(v * (0.97 + 0.03 * t)));
      const g = Math.min(255, Math.round(v * (0.985 + 0.015 * t)));
      const b = Math.min(255, Math.round(v + (t > 0.65 ? (t - 0.65) * 10 : 0)));
      PALETTE[i] = `rgb(${r},${g},${b})`;
    }

    const hash01 = (n) => {
      const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
      return s - Math.floor(s);
    };

    const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

    const smoothstep = (edge0, edge1, x) => {
      const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
      return t * t * (3 - 2 * t);
    };

    const smootherstep = (edge0, edge1, x) => {
      const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
      return t * t * t * (t * (t * 6 - 15) + 10);
    };

    // Typed arrays for zero-GC 60 FPS performance
    const rawCells = DATA.cells;
    const N = rawCells.length;

    const baseX = new Float32Array(N);
    const baseY = new Float32Array(N);
    const baseIdx = new Uint8Array(N);
    const baseLum = new Uint8Array(N);
    const regionArr = new Uint8Array(N);
    const hairWeight = new Float32Array(N);
    const hairStrand = new Uint8Array(N);
    const hairZone = new Uint8Array(N);
    const eyeU = new Float32Array(N);
    const eyeV = new Float32Array(N);

    const seedA = new Float32Array(N);
    const seedB = new Float32Array(N);
    const seedC = new Float32Array(N);

    const spawnTime = new Float32Array(N);
    const lockTime = new Float32Array(N);
    const fallStartY = new Float32Array(N);
    const fallDriftX = new Float32Array(N);
    const floatHold = new Float32Array(N);

    const curOffX = new Float32Array(N);
    const curOffY = new Float32Array(N);
    const curVelX = new Float32Array(N);
    const curVelY = new Float32Array(N);

    const hairEdgeIndices = [];

    for (let i = 0; i < N; i++) {
      const cell = rawCells[i];
      const col = cell[0];
      const row = cell[1];
      const idx = cell[2];
      const lum = cell[3];
      const reg = cell[4];
      const hw = cell[5] / 100;
      const hs = cell[6];
      const hz = cell[7];
      const uOrEdge = cell[8];
      const vInt = cell[9];

      baseX[i] = (col + 0.5) * CELL_W;
      baseY[i] = (row + 0.5) * CELL_H;
      baseIdx[i] = idx;
      baseLum[i] = lum;
      regionArr[i] = reg;
      hairWeight[i] = hw;
      hairStrand[i] = hs;
      hairZone[i] = hz;

      if (reg === R_EYE_L || reg === R_EYE_R) {
        eyeU[i] = uOrEdge / 100;
        eyeV[i] = vInt / 100;
      } else if (reg === R_HAIR && uOrEdge === 1) {
        hairEdgeIndices.push(i);
      }

      const r1 = hash01(i * 1.13 + row * 7.3 + col * 3.1);
      const r2 = hash01(i * 2.71 + col * 11.9 + row * 1.7);
      const r3 = hash01(i * 4.37 + row * 5.9 + col * 13.3);
      seedA[i] = r1;
      seedB[i] = r2;
      seedC[i] = r3;

      const rowFrac = row / (ROWS - 1);
      const colWave = Math.sin(col * 0.075 + row * 0.04) * 0.14 + (r1 - 0.5) * 0.24;
      const targetT = 0.58 + rowFrac * 4.05 + colWave;
      const fallDur = 0.58 + r2 * 0.68;

      lockTime[i] = clamp(targetT, 0.35, PHASE1_END - 0.06);
      spawnTime[i] = Math.max(0.02, lockTime[i] - fallDur);
      fallStartY[i] = -(115 + r3 * 225 + (1 - rowFrac) * 55);
      fallDriftX[i] = (r1 - 0.5) * 56;
      floatHold[i] = r3 > 0.76 ? 0.14 + (r3 - 0.76) * 0.72 : 0;
    }

    const bucketChar = Array.from({ length: BUCKETS }, () => new Uint8Array(N));
    const bucketX = Array.from({ length: BUCKETS }, () => new Float32Array(N));
    const bucketY = Array.from({ length: BUCKETS }, () => new Float32Array(N));
    const bucketCnt = new Int32Array(BUCKETS);

    const glowChar = new Uint8Array(N);
    const glowX = new Float32Array(N);
    const glowY = new Float32Array(N);
    const glowAlpha = new Float32Array(N);
    let glowCnt = 0;

    let vw = container.clientWidth || 400;
    let vh = container.clientHeight || 420;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const camera = {
      scale: 1,
      offsetX: 0,
      offsetY: 0,
      baseScale: 1,
      baseOffsetX: 0,
      baseOffsetY: 0,

      resize() {
        vw = Math.max(1, container.clientWidth);
        vh = Math.max(1, container.clientHeight);
        dpr = Math.min(window.devicePixelRatio || 1, 2);

        canvas.width = Math.round(vw * dpr);
        canvas.height = Math.round(vh * dpr);
        canvas.style.width = `${vw}px`;
        canvas.style.height = `${vh}px`;

        glowCanvas.width = Math.max(1, Math.round(vw * 0.28));
        glowCanvas.height = Math.max(1, Math.round(vh * 0.28));

        if (fullscreen) {
          const aspect = vw / Math.max(1, vh);
          if (aspect >= 1.28) {
            const sH = vh / SRC_H;
            const sW = vw / SRC_W;
            this.baseScale = Math.max(sH, sW);
            const activeWidth = (SRC_W - 285) * this.baseScale;
            if (activeWidth > vw * 0.96) {
              this.baseScale = (vw * 0.96) / (SRC_W - 285);
            }
            this.baseOffsetX = vw * 0.5 - 755 * this.baseScale;
            this.baseOffsetY = vh - SRC_H * this.baseScale;
          } else {
            this.baseScale = Math.min(vw / (SRC_W - 500), vh / SRC_H);
            this.baseOffsetX = vw * 0.5 - 755 * this.baseScale;
            this.baseOffsetY = (vh - SRC_H * this.baseScale) * 0.5;
          }
        } else {
          // Card mode: frame active portrait region cleanly (x: 525..1024, y: 30..576)
          this.baseScale = Math.min(vw / 515, Math.max(120, vh - 30) / 545);
          this.baseOffsetX = vw * 0.5 - 765 * this.baseScale;
          this.baseOffsetY = vh - SRC_H * this.baseScale;
        }
      },

      update(elapsed) {
        let zp = 0;
        if (elapsed > REVEAL_END) {
          const cycle = (elapsed - REVEAL_END) % 14.0;
          if (cycle < 3.4) {
            zp = smootherstep(0.0, 3.4, cycle);
          } else if (cycle < 7.4) {
            zp = 1.0;
          } else if (cycle < 10.8) {
            zp = 1.0 - smootherstep(7.4, 10.8, cycle);
          } else {
            zp = 0.0;
          }
        }

        let targetScale;
        if (fullscreen) {
          const closeScale = Math.min(vh / 335, vw / 430);
          targetScale = Math.max(this.baseScale * 1.48, Math.min(this.baseScale * 2.2, closeScale));
        } else {
          targetScale = this.baseScale * 1.56;
        }

        const postZoom = smoothstep(REVEAL_END, REVEAL_END + 2.5, elapsed);
        const breathZoom = postZoom * (Math.sin((elapsed - ZOOM_END) * 0.34) * 0.022);
        const breathPanX = postZoom * (Math.sin((elapsed - ZOOM_END) * 0.23) * 4.5);
        const breathPanY = postZoom * (Math.cos((elapsed - ZOOM_END) * 0.29) * 3.0);

        const focusX = FACE_CX + breathPanX;
        const focusY = FACE_CY + breathPanY;

        const curScale = this.baseScale + (targetScale - this.baseScale) * zp;
        const finalScale = curScale * (1 + breathZoom);

        const closeOffsetX = (fullscreen ? vw * 0.515 : vw * 0.5) - focusX * finalScale;
        const closeOffsetY = (fullscreen ? vh * 0.495 : vh * 0.47) - focusY * finalScale;

        this.scale = finalScale;
        this.offsetX = this.baseOffsetX + (closeOffsetX - this.baseOffsetX) * zp;
        this.offsetY = this.baseOffsetY + (closeOffsetY - this.baseOffsetY) * zp;
      },

      screenToPortraitX(sx) {
        return (sx - this.offsetX) / this.scale;
      },

      screenToPortraitY(sy) {
        return (sy - this.offsetY) / this.scale;
      },
    };

    const INTRO_PARTICLES = 135;
    const introP = Array.from({ length: INTRO_PARTICLES }, (_, k) => ({
      x: 520 + hash01(k * 9.1) * (SRC_W - 530),
      y: -hash01(k * 5.7) * 380,
      speed: 90 + hash01(k * 3.3) * 155,
      swayAmp: 3 + hash01(k * 7.9) * 8,
      swayFreq: 1.2 + hash01(k * 2.1) * 1.8,
      phase: hash01(k * 13.7) * Math.PI * 2,
      glyphIdx: 1 + Math.floor(hash01(k * 17.3) * 5),
      lum: 75 + Math.floor(hash01(k * 19.1) * 115),
    }));

    const STRAY_COUNT = 54;
    const strayParticles = [];
    if (hairEdgeIndices.length > 0) {
      for (let k = 0; k < STRAY_COUNT; k++) {
        const homeIdx = hairEdgeIndices[Math.floor(hash01(k * 11.7 + 3.1) * hairEdgeIndices.length)];
        strayParticles.push({
          homeIdx,
          phase: hash01(k * 6.3 + 1.9) * 14.0,
          period: 4.8 + hash01(k * 8.9) * 4.4,
          driftX: (baseX[homeIdx] < 755 ? -1 : 1) * (10 + hash01(k * 4.7) * 24),
          driftY: -6 + hash01(k * 15.1) * 22,
          curlFreq: 1.4 + hash01(k * 3.9) * 1.6,
          glyphIdx: 1 + Math.floor(hash01(k * 19.3) * 6),
        });
      }
    }

    const computeWindState = (t) => {
      const gust =
        0.72 +
        0.28 * Math.sin(t * 0.41) +
        0.18 * Math.sin(t * 0.73 + 1.4) +
        0.12 * Math.cos(t * 0.19 - 0.8);
      const crossDraft = Math.sin(t * 0.33 + 0.6) * 0.55 + Math.cos(t * 0.58) * 0.3;
      return { gust, crossDraft };
    };

    const eyeSystem = {
      blink: 0,
      blinkState: 'idle',
      blinkTimer: 0,
      nextBlinkIn: 6.25,
      doubleBlinkPending: false,
      gazeX: 0,
      gazeY: 0,
      targetGazeX: 0,
      targetGazeY: 0,
      idleSaccadeTimer: 2.2,
      idleTargetX: 0,
      idleTargetY: 0,
      shimmerPulse: 0,

      update(dt, elapsed, cursorState) {
        if (elapsed > 4.6) {
          if (this.blinkState === 'idle') {
            this.nextBlinkIn -= dt;
            if (this.blinkTimer <= 0 && this.nextBlinkIn <= 0) {
              this.blinkState = 'closing';
              this.blinkTimer = 0;
            }
          } else if (this.blinkState === 'closing') {
            const closeDur = 0.078;
            this.blinkTimer += dt;
            const p = clamp(this.blinkTimer / closeDur, 0, 1);
            this.blink = p * p * (2.2 - 1.2 * p);
            if (p >= 1) {
              this.blink = 1;
              this.blinkState = 'hold';
              this.blinkTimer = 0;
            }
          } else if (this.blinkState === 'hold') {
            this.blinkTimer += dt;
            this.blink = 1;
            if (this.blinkTimer >= 0.036) {
              this.blinkState = 'opening';
              this.blinkTimer = 0;
            }
          } else if (this.blinkState === 'opening') {
            const openDur = 0.145;
            this.blinkTimer += dt;
            const p = clamp(this.blinkTimer / openDur, 0, 1);
            const inv = 1 - p;
            this.blink = inv * inv * inv;
            if (p >= 1) {
              this.blink = 0;
              this.blinkState = 'idle';
              this.blinkTimer = 0;
              if (this.doubleBlinkPending) {
                this.doubleBlinkPending = false;
                this.nextBlinkIn = 0.19 + Math.random() * 0.11;
              } else {
                this.nextBlinkIn = 2.7 + Math.random() * 3.7;
                this.doubleBlinkPending = Math.random() < 0.17;
              }
            }
          }
        }

        this.idleSaccadeTimer -= dt;
        if (this.idleSaccadeTimer <= 0) {
          this.idleSaccadeTimer = 2.2 + Math.random() * 3.6;
          this.idleTargetX = (Math.random() - 0.5) * 0.14;
          this.idleTargetY = (Math.random() - 0.5) * 0.08;
        }

        const cursorActiveWeight = cursorState.active ? clamp(1 - cursorState.idleTime / 4.5, 0, 1) : 0;
        if (cursorActiveWeight > 0.02 && elapsed > 4.2) {
          const dx = cursorState.px - EYE_MID_X;
          const dy = cursorState.py - EYE_MID_Y;
          const cx = Math.atan(dx / 155) * (2 / Math.PI) * 0.27;
          const cy = Math.atan(dy / 135) * (2 / Math.PI) * 0.17;
          this.targetGazeX = cx * cursorActiveWeight + this.idleTargetX * (1 - cursorActiveWeight);
          this.targetGazeY = cy * cursorActiveWeight + this.idleTargetY * (1 - cursorActiveWeight);
        } else {
          this.targetGazeX = this.idleTargetX;
          this.targetGazeY = this.idleTargetY;
        }

        const lerpRate = 1 - Math.exp(-dt * 5.8);
        this.gazeX += (this.targetGazeX - this.gazeX) * lerpRate;
        this.gazeY += (this.targetGazeY - this.gazeY) * lerpRate;
        this.shimmerPulse = 0.5 + 0.5 * Math.sin(elapsed * 2.15) * Math.cos(elapsed * 0.87 + 0.5);
      },

      evaluateEyeCell(i, origLum) {
        const u = eyeU[i];
        const v = eyeV[i];
        const b = this.blink;

        const lidTop = -1.06 + b * 1.76;
        const lidBot = 1.06 - b * 0.18;

        const dome = Math.cos(u * 1.25) * 34 + Math.sin((v + 0.55) * 1.25) * 24;
        const creaseShadow = smoothstep(-0.35, -1.0, v) * 36;
        const microTex = (seedA[i] - 0.5) * 14;
        const lidSkinLum = clamp(154 + dome - creaseShadow + microTex, 68, 212);

        if (v < lidTop - 0.19) {
          return { lum: lidSkinLum, shimmer: 0, isLidSkin: true };
        }
        if (b > 0.05 && v <= lidTop + 0.18) {
          const edgeDist = Math.abs(v - lidTop) / 0.185;
          const lashLum = 8 + edgeDist * edgeDist * 42;
          return { lum: lashLum, shimmer: 0, isLidSkin: false };
        }
        if (b > 0.18 && v > lidBot) {
          return { lum: clamp(lidSkinLum * 0.9, 58, 185), shimmer: 0, isLidSkin: true };
        }

        let lum = origLum;
        const gx = this.gazeX;
        const gy = this.gazeY;
        const restU = -0.05;
        const restV = -0.04;
        const irisRU = 0.42;
        const irisRV = 0.66;

        const dRest = Math.hypot((u - restU) / irisRU, (v - restV) / irisRV);
        const dNew = Math.hypot((u - (restU + gx)) / irisRU, (v - (restV + gy)) / irisRV);
        const mRest = 1 - smoothstep(0.55, 1.15, dRest);
        const mNew = 1 - smoothstep(0.55, 1.15, dNew);
        const deltaIris = mNew - mRest;
        lum -= deltaIris * 128;

        if (deltaIris < -0.08) {
          lum = Math.max(lum, 138 + -deltaIris * 58);
        }

        const catchU = restU + gx + 0.18;
        const catchV = restV + gy - 0.22;
        const dCatch = Math.hypot((u - catchU) / 0.25, (v - catchV) / 0.36);
        const catchAmt = (1 - smoothstep(0.0, 1.0, dCatch)) * (1 - b);
        const shimmerStrength = catchAmt * (0.72 + 0.28 * this.shimmerPulse);
        lum += catchAmt * (64 + 28 * this.shimmerPulse);

        if (b > 0.05) {
          const shadowNearLid = 1 - smoothstep(0.18, 0.56, v - lidTop);
          lum *= 1 - shadowNearLid * 0.35 * b;
        }

        return { lum: clamp(lum, 0, 255), shimmer: shimmerStrength, isLidSkin: false };
      },
    };

    const MAX_RIPPLES = 8;
    const ripples = [];

    const cursor = {
      sx: -9999,
      sy: -9999,
      px: -9999,
      py: -9999,
      prevPx: -9999,
      prevPy: -9999,
      vx: 0,
      vy: 0,
      speed: 0,
      active: false,
      insideCanvas: false,
      idleTime: 10,
      rippleCooldown: 0,

      onMove(clientX, clientY) {
        const rect = canvas.getBoundingClientRect();
        this.sx = clientX - rect.left;
        this.sy = clientY - rect.top;
        this.insideCanvas =
          clientX >= rect.left &&
          clientX <= rect.right &&
          clientY >= rect.top &&
          clientY <= rect.bottom;
        this.active = true;
        this.idleTime = 0;
      },

      onLeave() {
        this.active = false;
        this.insideCanvas = false;
        this.vx = 0;
        this.vy = 0;
        this.speed = 0;
      },

      update(dt) {
        this.idleTime += dt;
        this.rippleCooldown = Math.max(0, this.rippleCooldown - dt);

        if (this.active) {
          const newPx = camera.screenToPortraitX(this.sx);
          const newPy = camera.screenToPortraitY(this.sy);
          if (this.prevPx < -5000) {
            this.prevPx = newPx;
            this.prevPy = newPy;
          }
          const rawVx = (newPx - this.prevPx) / Math.max(dt, 0.008);
          const rawVy = (newPy - this.prevPy) / Math.max(dt, 0.008);
          const damp = 1 - Math.exp(-dt * 12);
          this.vx += (clamp(rawVx, -900, 900) - this.vx) * damp;
          this.vy += (clamp(rawVy, -900, 900) - this.vy) * damp;
          this.speed = Math.hypot(this.vx, this.vy);
          this.px = newPx;
          this.py = newPy;
          this.prevPx = newPx;
          this.prevPy = newPy;

          if (this.insideCanvas && this.speed > 55 && this.rippleCooldown <= 0) {
            if (ripples.length >= MAX_RIPPLES) ripples.shift();
            ripples.push({
              x: newPx,
              y: newPy,
              radius: 10,
              maxRadius: 95 + Math.min(85, this.speed * 0.14),
              strength: Math.min(1.0, 0.35 + this.speed / 480),
              age: 0,
              life: 0.95,
            });
            this.rippleCooldown = 0.11;
          }
        } else {
          const decay = Math.exp(-dt * 7);
          this.vx *= decay;
          this.vy *= decay;
          this.speed *= decay;
          this.prevPx = -9999;
          this.prevPy = -9999;
        }

        for (let r = ripples.length - 1; r >= 0; r--) {
          const rp = ripples[r];
          rp.age += dt;
          const p = rp.age / rp.life;
          if (p >= 1) {
            ripples.splice(r, 1);
          } else {
            rp.radius = 10 + (rp.maxRadius - 10) * (1 - (1 - p) * (1 - p));
          }
        }
      },
    };

    const handlePointerMove = (e) => cursor.onMove(e.clientX, e.clientY);
    const handlePointerDown = (e) => {
      const rect = canvas.getBoundingClientRect();
      if (
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom
      ) {
        cursor.onMove(e.clientX, e.clientY);
        if (ripples.length >= MAX_RIPPLES) ripples.shift();
        ripples.push({
          x: camera.screenToPortraitX(e.clientX - rect.left),
          y: camera.screenToPortraitY(e.clientY - rect.top),
          radius: 8,
          maxRadius: 155,
          strength: 1.0,
          age: 0,
          life: 1.1,
        });
      }
    };
    const handleBlur = () => cursor.onLeave();

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('blur', handleBlur, { passive: true });

    camera.resize();
    const resizeObs = new ResizeObserver(() => camera.resize());
    resizeObs.observe(container);

    // Wait until scrolled into view before playing materialization Phase 1
    let isVisible = fullscreen;
    let startTime = null;
    let lastTime = performance.now();
    let frameId = null;

    let interObs = null;
    if (!fullscreen) {
      interObs = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              isVisible = true;
              if (startTime === null) {
                startTime = performance.now();
                lastTime = startTime;
              }
            } else {
              isVisible = false;
            }
          });
        },
        { threshold: 0.15 }
      );
      interObs.observe(container);
    } else {
      startTime = performance.now();
    }

    const renderFrame = (now) => {
      frameId = requestAnimationFrame(renderFrame);
      if (!isVisible) {
        lastTime = now;
        return;
      }

      if (startTime === null) {
        startTime = now;
      }

      const rawDt = (now - lastTime) * 0.001;
      const dt = clamp(rawDt, 0.001, 0.05);
      lastTime = now;

      const elapsed = (now - startTime) * 0.001;

      camera.update(elapsed);
      cursor.update(dt);
      eyeSystem.update(dt, elapsed, cursor);

      const wind = computeWindState(elapsed);
      const hairFlowStrength = smoothstep(0.6, 5.4, elapsed);
      const liveRamp = smoothstep(3.8, 6.2, elapsed);
      const breathPhase = elapsed * 1.15;
      const bodyBreathY = Math.sin(breathPhase) * 0.72 * liveRamp;
      const handBreathY = Math.sin(breathPhase - 0.35) * 0.44 * liveRamp;
      const faceBreathY = Math.sin(breathPhase - 0.55) * 0.28 * liveRamp;
      const faceBreathX = Math.sin(elapsed * 0.42) * 0.16 * liveRamp;

      bucketCnt.fill(0);
      glowCnt = 0;

      const scale = camera.scale;
      const offX = camera.offsetX;
      const offY = camera.offsetY;
      const interactRamp = smoothstep(2.5, 5.2, elapsed);
      const curRadius = 96;
      const curRadiusSq = curRadius * curRadius;
      const springK = 28.0;
      const damping = Math.exp(-dt * 7.8);

      for (let i = 0; i < N; i++) {
        const tSpawn = spawnTime[i];
        if (elapsed < tSpawn) continue;

        const reg = regionArr[i];
        const bx = baseX[i];
        const by = baseY[i];
        const tLock = lockTime[i];

        let px = bx;
        let py = by;
        let lum = baseLum[i];
        let charIdx = baseIdx[i];
        let extraGlow = 0;

        let matAlpha = 1.0;
        if (elapsed < tLock) {
          const dur = tLock - tSpawn;
          const p = clamp((elapsed - tSpawn) / dur, 0, 1);
          const hold = floatHold[i];

          if (hold > 0 && p > 1 - hold) {
            const hp = (p - (1 - hold)) / hold;
            const hoverEase = 1 - smootherstep(0, 1, hp);
            px += Math.sin(elapsed * 9.5 + seedA[i] * 20) * 3.8 * hoverEase;
            py += Math.cos(elapsed * 7.5 + seedB[i] * 20) * 3.2 * hoverEase - 5.5 * hoverEase;
            matAlpha = 0.72 + 0.28 * hp;
          } else {
            const fp = hold > 0 ? p / (1 - hold) : p;
            const inv = 1 - fp;
            const fallEase = inv * inv * inv;
            py += fallStartY[i] * fallEase;
            px += fallDriftX[i] * fallEase + Math.sin(fp * Math.PI * 2 + seedA[i] * 6.28) * 5.0 * inv;
            matAlpha = smoothstep(0.0, 0.22, fp) * (0.45 + 0.55 * fp);
          }

          if (p < 0.82) {
            const gStep = Math.floor(elapsed * 14 + seedB[i] * 10) % FALL_GLYPHS.length;
            charIdx = Math.min(
              RAMP_LEN - 1,
              Math.max(1, Math.round(1 + (gStep / FALL_GLYPHS.length) * Math.max(2, charIdx)))
            );
          }
          lum = Math.max(lum, 150) * matAlpha;
        } else {
          const sinceLock = elapsed - tLock;
          if (sinceLock < 0.42) {
            const gleam = 1 - sinceLock / 0.42;
            const g2 = gleam * gleam;
            lum = Math.min(255, lum + g2 * 65);
            extraGlow += g2 * 0.45;
          }
        }

        if (reg === R_HAIR) {
          const hw = hairWeight[i] * hairFlowStrength;
          const hs = hairStrand[i];
          const hz = hairZone[i];
          const strandPhase = hs * 0.78 + seedA[i] * 0.35;

          let waveX = 0;
          let waveY = 0;
          let waveCrest = 0;

          if (hz === 0) {
            const w1 = Math.sin(by * 0.028 - elapsed * 1.65 + strandPhase);
            waveX = w1 * 3.0 * hw * wind.gust;
            waveY = Math.cos(by * 0.028 - elapsed * 1.65 + strandPhase) * 1.4 * hw;
            waveCrest = w1;
          } else if (hz === 1) {
            const w1 = Math.sin(by * 0.024 - elapsed * 1.95 + strandPhase);
            const w2 = Math.sin(by * 0.044 - elapsed * 2.85 + strandPhase * 1.65);
            waveX = (w1 * 4.4 + w2 * 2.0 + wind.crossDraft * 1.8) * hw * wind.gust;
            waveY = (Math.cos(by * 0.024 - elapsed * 1.95 + strandPhase) * 1.8 + w2 * 0.9) * hw;
            waveCrest = 0.65 * w1 + 0.35 * w2;
          } else if (hz === 2) {
            const w1 = Math.sin(by * 0.025 - elapsed * 1.72 + strandPhase + 1.9);
            const w2 = Math.sin(by * 0.042 - elapsed * 2.58 + strandPhase * 1.4);
            waveX = (w1 * 3.8 + w2 * 1.8 + wind.crossDraft * 1.4) * hw * wind.gust;
            waveY = Math.cos(by * 0.025 - elapsed * 1.72 + strandPhase + 1.9) * 1.5 * hw;
            waveCrest = 0.65 * w1 + 0.35 * w2;
          } else {
            const dirSign = hz === 3 ? -1 : 1;
            const w1 = Math.sin(by * 0.027 - elapsed * 2.28 + strandPhase * 1.25 + dirSign * 0.9);
            const w2 = Math.cos(by * 0.048 - elapsed * 3.35 + seedB[i] * 6.28);
            waveX = (w1 * 6.6 + w2 * 2.6) * hw * wind.gust;
            waveY = Math.cos(by * 0.027 - elapsed * 2.28 + strandPhase) * 2.4 * hw;
            waveCrest = 0.6 * w1 + 0.4 * w2;
          }

          px += waveX;
          py += waveY;

          if (elapsed >= tLock && charIdx > 0) {
            const lumRipple = waveCrest * 26 * hw;
            lum = clamp(lum + lumRipple, 28, 255);
            const idxShift = Math.round(waveCrest * 1.65 * hw);
            charIdx = clamp(charIdx + idxShift, 1, RAMP_LEN - 1);
            if (waveCrest > 0.62 && lum > 155) {
              extraGlow += (waveCrest - 0.62) * 0.45 * hw;
            }
          }
        } else if (reg === R_EYE_L || reg === R_EYE_R) {
          px += faceBreathX;
          py += faceBreathY;
          if (elapsed >= tLock) {
            const res = eyeSystem.evaluateEyeCell(i, lum);
            lum = res.lum;
            if (lum < 14) {
              charIdx = 0;
            } else if (res.isLidSkin) {
              const lidStep = clamp(
                Math.floor(((lum - 48) / 172) * (LID_SKIN_RAMP.length - 1)),
                0,
                LID_SKIN_RAMP.length - 1
              );
              charIdx = LID_SKIN_RAMP[lidStep];
            } else {
              charIdx = clamp(Math.floor(Math.pow(lum / 255, 0.92) * (RAMP_LEN - 1)), 1, RAMP_LEN - 1);
            }
            extraGlow += res.shimmer * 0.78;
          }
        } else if (reg === R_FACE || reg === R_BINDI) {
          px += faceBreathX;
          py += faceBreathY;
        } else if (reg === R_HAND) {
          px += faceBreathX * 0.55;
          py += handBreathY;
        } else if (reg === R_BODY) {
          py += bodyBreathY;
        }

        if (elapsed >= tLock && charIdx > 0 && reg !== R_BINDI && reg !== R_EYE_L && reg !== R_EYE_R) {
          const flicker = Math.sin(elapsed * (1.8 + seedA[i] * 2.9) + seedB[i] * 62.8);
          const hiWeight = lum > 155 ? 1.0 : 0.42;
          lum = clamp(lum + flicker * 11 * hiWeight, 22, 255);
          if (seedC[i] > 0.86 && lum > 135 && flicker > 0.82) {
            charIdx = clamp(charIdx + (seedA[i] > 0.5 ? 1 : -1), 1, RAMP_LEN - 1);
          }
        }

        let forceX = 0;
        let forceY = 0;
        let rippleGlint = 0;

        if (interactRamp > 0.01 && elapsed >= tLock) {
          const resp =
            reg === R_HAIR
              ? 1.72
              : reg === R_EYE_L || reg === R_EYE_R || reg === R_BINDI
              ? 0.24
              : reg === R_FACE
              ? 0.42
              : 0.92;

          if (cursor.active && cursor.insideCanvas) {
            const dx = px - cursor.px;
            const dy = py - cursor.py;
            const d2 = dx * dx + dy * dy;
            if (d2 < curRadiusSq && d2 > 0.001) {
              const dist = Math.sqrt(d2);
              const falloff = 1 - dist / curRadius;
              const smoothF = falloff * falloff * (3 - 2 * falloff);
              const nx = dx / dist;
              const ny = dy / dist;

              const push = 310 * smoothF * resp * interactRamp;
              forceX += nx * push - ny * push * 0.16;
              forceY += ny * push + nx * push * 0.16;

              if (reg === R_HAIR && cursor.speed > 12) {
                const drag = smoothF * 0.52 * hairWeight[i] * interactRamp;
                forceX += cursor.vx * drag;
                forceY += cursor.vy * drag;
              }

              rippleGlint += smoothF * 28 * resp;
            }
          }

          for (let r = 0; r < ripples.length; r++) {
            const rp = ripples[r];
            const dx = px - rp.x;
            const dy = py - rp.y;
            const dist = Math.hypot(dx, dy);
            const band = Math.abs(dist - rp.radius);
            if (band < 26 && dist > 1) {
              const wave = Math.cos((band / 26) * Math.PI * 0.5);
              const env = (1 - rp.age / rp.life) * rp.strength * wave * wave;
              const nx = dx / dist;
              const ny = dy / dist;
              const rPush = 240 * env * resp * interactRamp;
              forceX += nx * rPush;
              forceY += ny * rPush;
              rippleGlint += env * 34;
            }
          }
        }

        const vx = (curVelX[i] + (forceX - curOffX[i] * springK) * dt) * damping;
        const vy = (curVelY[i] + (forceY - curOffY[i] * springK) * dt) * damping;
        let ox = curOffX[i] + vx * dt;
        let oy = curOffY[i] + vy * dt;

        const maxDisp =
          reg === R_HAIR
            ? 34
            : reg === R_FACE || reg === R_EYE_L || reg === R_EYE_R || reg === R_BINDI
            ? 7.5
            : 20;
        const dMag = Math.hypot(ox, oy);
        if (dMag > maxDisp) {
          const s = maxDisp / dMag;
          ox *= s;
          oy *= s;
        }

        curVelX[i] = vx;
        curVelY[i] = vy;
        curOffX[i] = ox;
        curOffY[i] = oy;

        px += ox;
        py += oy;

        if (rippleGlint > 0.5 && charIdx > 0) {
          lum = clamp(lum + rippleGlint, 0, 255);
          extraGlow += Math.min(0.45, rippleGlint / 90);
        }

        if (charIdx <= 0 || lum < 16) continue;

        const sx = offX + px * scale;
        const sy = offY + py * scale;
        if (sx < -24 || sx > vw + 24 || sy < -24 || sy > vh + 24) continue;

        const bIdx = clamp(Math.floor(((lum - 16) / 239) * (BUCKETS - 1)), 0, BUCKETS - 1);
        const pos = bucketCnt[bIdx]++;
        bucketChar[bIdx][pos] = charIdx;
        bucketX[bIdx][pos] = sx;
        bucketY[bIdx][pos] = sy;

        if (lum > 186 || extraGlow > 0.14) {
          const gStrength = clamp(((lum - 180) / 75) * 0.55 + extraGlow, 0.1, 1.0);
          glowChar[glowCnt] = charIdx;
          glowX[glowCnt] = sx;
          glowY[glowCnt] = sy;
          glowAlpha[glowCnt] = gStrength;
          glowCnt++;
        }
      }

      if (elapsed < PHASE1_END + 0.35) {
        const dustFade =
          smoothstep(0.0, 0.45, elapsed) * (1 - smoothstep(PHASE1_END - 0.9, PHASE1_END + 0.2, elapsed));
        const frontierY = clamp((elapsed / (PHASE1_END - 0.25)) * SRC_H, 0, SRC_H);
        for (let k = 0; k < INTRO_PARTICLES; k++) {
          const p = introP[k];
          const py = ((p.y + elapsed * p.speed) % (SRC_H + 140)) - 70;
          const distAhead = py - frontierY;
          if (distAhead > 110 || py < -30) continue;
          const localFade = dustFade * (1 - smoothstep(15, 110, distAhead));
          const lum = p.lum * localFade;
          if (lum < 22) continue;

          const px = p.x + Math.sin(elapsed * p.swayFreq + p.phase) * p.swayAmp;
          const sx = offX + px * scale;
          const sy = offY + py * scale;
          if (sx < -20 || sx > vw + 20 || sy < -20 || sy > vh + 20) continue;

          const bIdx = clamp(Math.floor(((lum - 16) / 239) * (BUCKETS - 1)), 0, BUCKETS - 1);
          const pos = bucketCnt[bIdx]++;
          bucketChar[bIdx][pos] = p.glyphIdx;
          bucketX[bIdx][pos] = sx;
          bucketY[bIdx][pos] = sy;
        }
      }

      if (elapsed > 3.2 && strayParticles.length > 0) {
        const strayRamp = smoothstep(3.2, 6.2, elapsed);
        for (let k = 0; k < strayParticles.length; k++) {
          const sp = strayParticles[k];
          const hi = sp.homeIdx;
          if (elapsed < lockTime[hi]) continue;

          const cycle = ((elapsed + sp.phase) % sp.period) / sp.period;
          if (cycle > 0.68) continue;
          const p = cycle / 0.68;
          const arc = Math.sin(p * Math.PI);
          const arcSmooth = arc * arc;

          const px =
            baseX[hi] +
            sp.driftX * arcSmooth * wind.gust +
            Math.sin(p * Math.PI * 2 * sp.curlFreq + sp.phase) * 5.5 * arc;
          const py =
            baseY[hi] +
            sp.driftY * arcSmooth +
            Math.cos(p * Math.PI * 2 + sp.phase) * 4.5 * arc;

          const sx = offX + px * scale;
          const sy = offY + py * scale;
          if (sx < -20 || sx > vw + 20 || sy < -20 || sy > vh + 20) continue;

          const lum = (92 + 78 * arc) * strayRamp;
          if (lum < 22) continue;

          const bIdx = clamp(Math.floor(((lum - 16) / 239) * (BUCKETS - 1)), 0, BUCKETS - 1);
          const pos = bucketCnt[bIdx]++;
          bucketChar[bIdx][pos] = sp.glyphIdx;
          bucketX[bIdx][pos] = sx;
          bucketY[bIdx][pos] = sy;
        }
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#030306';
      ctx.fillRect(0, 0, vw, vh);

      const fontSize = Math.max(4.5, CELL_H * scale * 1.13);
      ctx.font = `500 ${fontSize.toFixed(2)}px "JetBrains Mono", "SF Mono", "Menlo", "Consolas", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      for (let b = 0; b < BUCKETS; b++) {
        const cnt = bucketCnt[b];
        if (cnt === 0) continue;
        ctx.fillStyle = PALETTE[b];
        const chars = bucketChar[b];
        const xs = bucketX[b];
        const ys = bucketY[b];
        for (let j = 0; j < cnt; j++) {
          ctx.fillText(RAMP[chars[j]], xs[j], ys[j]);
        }
      }

      if (glowCnt > 0) {
        const gw = glowCanvas.width;
        const gh = glowCanvas.height;
        const gsx = gw / vw;
        const gsy = gh / vh;

        glowCtx.clearRect(0, 0, gw, gh);
        const gFontSize = Math.max(2.2, fontSize * gsy * 1.18);
        glowCtx.font = `600 ${gFontSize.toFixed(2)}px "JetBrains Mono", "SF Mono", "Menlo", "Consolas", monospace`;
        glowCtx.textAlign = 'center';
        glowCtx.textBaseline = 'middle';
        glowCtx.fillStyle = 'rgba(236, 244, 255, 0.85)';

        for (let j = 0; j < glowCnt; j++) {
          if (glowAlpha[j] > 0.22) {
            glowCtx.fillText(RAMP[glowChar[j]], glowX[j] * gsx, glowY[j] * gsy);
          }
        }

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.28;
        if ('filter' in ctx) {
          ctx.filter = 'blur(3.5px)';
        }
        ctx.drawImage(glowCanvas, 0, 0, vw, vh);
        ctx.restore();
      }
    };

    frameId = requestAnimationFrame(renderFrame);

    return () => {
      if (frameId) cancelAnimationFrame(frameId);
      if (interObs) interObs.disconnect();
      resizeObs.disconnect();
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('blur', handleBlur);
    };
  }, [fullscreen, replayKey]);

  return (
    <div ref={containerRef} className="relative w-full h-full select-none touch-none">
      <canvas
        ref={canvasRef}
        aria-label="Mithun M Living ASCII Portrait"
        className="block w-full h-full"
      />
    </div>
  );
}

export default function AsciiPortrait() {
  const [replayKey, setReplayKey] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setIsFullscreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullscreen]);

  return (
    <>
      {/* Inline Identity Portrait Card */}
      <div className="relative rounded-2xl overflow-hidden bg-[#030306] border border-amber-500/30 shadow-[0_0_35px_rgba(245,158,11,0.12)] group h-[420px] sm:h-[460px] flex flex-col">
        {/* Top Biometric HUD Overlay */}
        <div className="absolute top-0 left-0 right-0 z-10 flex items-center justify-between px-4 py-3 bg-gradient-to-b from-black/85 via-black/45 to-transparent pointer-events-none">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shadow-[0_0_8px_rgba(52,211,153,0.9)]"></span>
            <span className="font-mono text-[10px] tracking-widest text-zinc-200 uppercase">
              LIVING_ASCII_PORTRAIT // 240×100
            </span>
          </div>

          <div className="flex items-center gap-1.5 pointer-events-auto">
            <button
              onClick={() => setReplayKey((k) => k + 1)}
              className="p-1.5 rounded-lg bg-zinc-900/80 hover:bg-amber-500/20 border border-zinc-700/70 hover:border-amber-400/60 text-zinc-300 hover:text-amber-300 transition-all cursor-pointer"
              title="Replay ASCII Materialization"
              aria-label="Replay ASCII Materialization"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setIsFullscreen(true)}
              className="p-1.5 rounded-lg bg-zinc-900/80 hover:bg-amber-500/20 border border-zinc-700/70 hover:border-amber-400/60 text-zinc-300 hover:text-amber-300 transition-all cursor-pointer"
              title="Expand Fullscreen Interactive Portrait"
              aria-label="Expand Fullscreen Portrait"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Live ASCII Simulation Canvas */}
        <div className="flex-1 w-full h-full cursor-crosshair">
          <AsciiCanvas fullscreen={false} replayKey={replayKey} />
        </div>

        {/* Bottom Subtle Interactive Telemetry Footer */}
        <div className="absolute bottom-0 left-0 right-0 z-10 flex items-center justify-between px-4 py-2.5 bg-gradient-to-t from-black/90 via-black/50 to-transparent pointer-events-none">
          <div className="flex items-center gap-2 text-[10px] font-mono text-zinc-400">
            <Eye className="w-3 h-3 text-amber-400" />
            <span>GAZE TRACKING &bull; HOVER TO RIPPLE</span>
          </div>
          <div className="flex items-center gap-1.5 text-[10px] font-mono text-amber-400/90">
            <Sparkles className="w-3 h-3" />
            <span>MITHUN M</span>
          </div>
        </div>
      </div>

      {/* Fullscreen Immersive Experience Modal */}
      {isFullscreen && (
        <div
          className="fixed inset-0 z-[120] bg-black flex flex-col"
          role="dialog"
          aria-modal="true"
          aria-label="Mithun M Living ASCII Portrait Fullscreen"
        >
          {/* Floating Controls Bar */}
          <div className="absolute top-4 left-4 right-4 z-10 flex items-center justify-between pointer-events-none">
            <div className="px-3.5 py-1.5 rounded-full bg-zinc-950/80 border border-amber-500/30 backdrop-blur-md flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
              <span className="font-mono text-[11px] text-zinc-200 tracking-wider uppercase">
                MITHUN M // LIVING NEURAL ASCII PORTRAIT (6,011 NODES)
              </span>
            </div>

            <div className="flex items-center gap-2 pointer-events-auto">
              <button
                onClick={() => setReplayKey((k) => k + 1)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-zinc-950/85 hover:bg-amber-500/20 border border-zinc-700 hover:border-amber-400/60 text-xs font-mono text-zinc-200 hover:text-amber-300 transition-all cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Replay</span>
              </button>
              <button
                onClick={() => setIsFullscreen(false)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-zinc-950/85 hover:bg-amber-500/20 border border-zinc-700 hover:border-amber-400/60 text-xs font-mono text-zinc-200 hover:text-amber-300 transition-all cursor-pointer"
              >
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Close (ESC)</span>
              </button>
            </div>
          </div>

          <div className="flex-1 w-full h-full cursor-crosshair">
            <AsciiCanvas fullscreen={true} replayKey={replayKey} />
          </div>
        </div>
      )}
    </>
  );
}
