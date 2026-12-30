import { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import {
  playCountdownBeep,
  playCrashSound,
  playFlapSound,
  playMilestoneSound,
  playPointSound,
} from '../utils/sound.ts';

import {
  MIN_BET,
  STANDARD_MAX_BET,
  isHighStakesBet,
} from '../../shared/types.ts';

interface FlappyBirdCanvasProps {
  mode: 'preview' | 'ready' | 'countdown' | 'playing' | 'ended';
  targetPillars: number;
  betAmount?: number;
  prizeLabel?: string;
  onRequestStart?: () => void;
  onCountdownComplete?: () => void;
  onScore?: (score: number) => void;
  onGoalReached?: (finalScore: number) => void;
  onCrash?: (finalScore: number) => void;
  compact?: boolean;
  muted?: boolean;
  onToggleMute?: () => void;
}

interface Pipe {
  id: number;
  x: number;
  width: number;
  gapY: number;
  gapHeight: number;
  passed: boolean;
  number: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  shape: 'circle' | 'rect';
}

interface Cloud {
  x: number;
  y: number;
  scale: number;
  speed: number;
}

const LOGICAL_WIDTH = 440;
const LOGICAL_HEIGHT = 600;
const GROUND_HEIGHT = 96;
const BIRD_X = 112;
const BIRD_RADIUS = 15;
const STANDARD_PIPE_WIDTH = 68;
const HIGH_STAKES_PIPE_WIDTH = 88;
const PREVIEW_PIPE_SPACING = 232;
const GRAVITY = 1320;
const FLAP_VELOCITY = -410;

function getBetDifficulty(betAmount: number): number {
  return Math.max(0, Math.min(1, (betAmount - MIN_BET) / (STANDARD_MAX_BET - MIN_BET)));
}

function getPipeWidth(betAmount: number): number {
  return isHighStakesBet(betAmount) ? HIGH_STAKES_PIPE_WIDTH : STANDARD_PIPE_WIDTH;
}

function isFinalStretch(pipeNumber: number, target: number): number {
  const remaining = target - pipeNumber;
  // Returns 1 (3rd from last), 2 (2nd from last), 3 (final goal pillar), or 0 otherwise
  if (remaining === 2) return 1;
  if (remaining === 1) return 2;
  if (remaining === 0) return 3;
  return 0;
}

function getGapHeight(pipeNumber: number, target: number, betAmount: number): number {
  const highStakes = isHighStakesBet(betAmount);
  const difficulty = getBetDifficulty(betAmount);
  const stretch = isFinalStretch(pipeNumber, target);

  if (highStakes) {
    const base = 114 - Math.min(10, Math.max(0, betAmount - (STANDARD_MAX_BET + 5)) / 40);
    if (stretch === 1) return Math.max(100, base - 4);
    if (stretch === 2) return Math.max(100, base - 7);
    if (stretch === 3) return Math.max(100, base - 10);
    return Math.max(104, base);
  }

  const base = 148 - difficulty * 30;
  if (stretch === 1) return Math.max(102, base - 6);
  if (stretch === 2) return Math.max(102, base - 10);
  if (stretch === 3) return Math.max(102, base - 14);
  return Math.max(114, base);
}

function getNextPipeSpacing(betAmount: number, pipeNumber: number): number {
  const highStakes = isHighStakesBet(betAmount);
  const wave = pipeNumber % 2 === 0 ? -1 : 1;

  if (highStakes) {
    const center = 242 - Math.min(16, Math.max(0, betAmount - (STANDARD_MAX_BET + 5)) / 50);
    const jitter = (Math.random() - 0.5) * 20;
    return Math.max(206, Math.round(center + wave * 26 + jitter));
  }

  const difficulty = getBetDifficulty(betAmount);
  const center = 226 - difficulty * 28;
  const amplitude = 14 + difficulty * 14;
  const jitter = (Math.random() - 0.5) * 18;
  return Math.max(178, Math.round(center + wave * amplitude + jitter));
}

function getPipeSpeed(score: number, target: number, betAmount: number): number {
  const highStakes = isHighStakesBet(betAmount);
  const difficulty = getBetDifficulty(betAmount);
  const base = highStakes
    ? Math.min(312, 254 + Math.min(28, Math.max(0, betAmount - (STANDARD_MAX_BET + 5)) / 30) + score * 1.8)
    : Math.min(258, 184 + difficulty * 46 + score * 1.6);

  const nextPipeNumber = score + 1;
  const stretch = isFinalStretch(nextPipeNumber, target);
  if (stretch === 1) return base + 14;
  if (stretch === 2) return base + 22;
  if (stretch === 3) return base + 30;
  return base;
}

export function FlappyBirdCanvas({
  mode,
  targetPillars,
  betAmount = MIN_BET,
  prizeLabel,
  onRequestStart,
  onCountdownComplete,
  onScore,
  onGoalReached,
  onCrash,
  compact = false,
  muted = false,
  onToggleMute,
}: FlappyBirdCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hudScore, setHudScore] = useState(0);
  const [countdownValue, setCountdownValue] = useState<number | null>(null);
  const [showTargetBanner, setShowTargetBanner] = useState(false);
  const targetBannerRef = useRef(0);

  const modeRef = useRef(mode);
  const targetRef = useRef(targetPillars);
  const betAmountRef = useRef(betAmount);
  const mutedRef = useRef(muted);
  const onScoreRef = useRef(onScore);
  const onGoalReachedRef = useRef(onGoalReached);
  const onCrashRef = useRef(onCrash);
  const onRequestStartRef = useRef(onRequestStart);
  const onCountdownCompleteRef = useRef(onCountdownComplete);

  modeRef.current = mode;
  targetRef.current = targetPillars;
  betAmountRef.current = betAmount;
  mutedRef.current = muted;
  onScoreRef.current = onScore;
  onGoalReachedRef.current = onGoalReached;
  onCrashRef.current = onCrash;
  onRequestStartRef.current = onRequestStart;
  onCountdownCompleteRef.current = onCountdownComplete;

  const gameRef = useRef<{
    birdY: number;
    birdVy: number;
    birdRotation: number;
    wingPhase: number;
    groundOffset: number;
    pipes: Pipe[];
    particles: Particle[];
    clouds: Cloud[];
    nextPipeNumber: number;
    score: number;
    celebrated: boolean;
    hitFlash: number;
    time: number;
    dead: boolean;
    won: boolean;
  }>({
    birdY: 255,
    birdVy: 0,
    birdRotation: 0,
    wingPhase: 0,
    groundOffset: 0,
    pipes: [],
    particles: [],
    clouds: [
      { x: 50, y: 84, scale: 0.9, speed: 12 },
      { x: 240, y: 126, scale: 1.15, speed: 16 },
      { x: 390, y: 74, scale: 0.72, speed: 9 },
      { x: 160, y: 185, scale: 0.65, speed: 7 },
    ],
    nextPipeNumber: 1,
    score: 0,
    celebrated: false,
    hitFlash: 0,
    time: 0,
    dead: false,
    won: false,
  });

  const resetWorld = useCallback((populatePreview = false) => {
    const g = gameRef.current;
    g.birdY = 248;
    g.birdVy = 0;
    g.birdRotation = 0;
    g.pipes = [];
    g.particles = [];
    g.score = 0;
    g.celebrated = false;
    g.hitFlash = 0;
    g.dead = false;
    g.won = false;
    g.nextPipeNumber = 1;
    setHudScore(0);
    targetBannerRef.current = 0;
    setShowTargetBanner(false);

    let nextX = populatePreview ? 260 : LOGICAL_WIDTH + 90;
    const activeBet = betAmountRef.current;
    const pipeWidth = populatePreview ? STANDARD_PIPE_WIDTH : getPipeWidth(activeBet);
    const count = 4;
    for (let i = 0; i < count; i++) {
      const pipeNum = g.nextPipeNumber;
      const gapHeight = populatePreview ? 156 : getGapHeight(pipeNum, targetRef.current, activeBet);
      const minGapY = 92 + gapHeight / 2;
      const maxGapY = LOGICAL_HEIGHT - GROUND_HEIGHT - 86 - gapHeight / 2;
      const gapY = minGapY + Math.random() * (maxGapY - minGapY);
      g.pipes.push({
        id: pipeNum,
        x: nextX,
        width: pipeWidth,
        gapY,
        gapHeight,
        passed: false,
        number: pipeNum,
      });
      nextX += populatePreview ? PREVIEW_PIPE_SPACING : getNextPipeSpacing(activeBet, pipeNum);
      g.nextPipeNumber += 1;
    }
  }, []);

  // Reset whenever transitioning into playing, countdown, ready, or preview
  useEffect(() => {
    if (mode === 'playing') {
      setCountdownValue(null);
      resetWorld(false);
      // Give player a gentle opening hop
      gameRef.current.birdVy = FLAP_VELOCITY * 0.72;
      playFlapSound(mutedRef.current);
    } else if (mode === 'countdown') {
      resetWorld(false);
      setCountdownValue(4);
      playCountdownBeep(mutedRef.current, false);
    } else if (mode === 'ready' || mode === 'preview') {
      setCountdownValue(null);
      resetWorld(true);
    }
  }, [mode, resetWorld]);

  // Drive the 4 -> 3 -> 2 -> 1 countdown timer
  useEffect(() => {
    if (mode !== 'countdown' || countdownValue === null) return;
    const timer = window.setTimeout(() => {
      if (countdownValue <= 1) {
        setCountdownValue(null);
        playCountdownBeep(mutedRef.current, true);
        onCountdownCompleteRef.current?.();
      } else {
        const next = countdownValue - 1;
        setCountdownValue(next);
        playCountdownBeep(mutedRef.current, false);
      }
    }, 850);
    return () => window.clearTimeout(timer);
  }, [mode, countdownValue]);

  const spawnBurst = useCallback((x: number, y: number, count: number, palette: string[], shape: 'circle' | 'rect') => {
    const g = gameRef.current;
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 70 + Math.random() * 210;
      g.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 80,
        size: shape === 'rect' ? 4 + Math.random() * 5 : 2.5 + Math.random() * 3.5,
        color: palette[i % palette.length],
        life: 0,
        maxLife: 0.55 + Math.random() * 0.45,
        shape,
      });
    }
  }, []);

  const triggerFlap = useCallback(() => {
    const currentMode = modeRef.current;
    if (currentMode === 'ready') {
      onRequestStartRef.current?.();
      return;
    }
    if (currentMode !== 'playing') return;
    const g = gameRef.current;
    if (g.dead || g.won) return;
    g.birdVy = FLAP_VELOCITY;
    playFlapSound(mutedRef.current);
    spawnBurst(BIRD_X - 10, g.birdY + 6, 4, ['#fef3c7', '#fde68a', '#ffffff'], 'circle');
  }, [spawnBurst]);

  // Keyboard bindings
  useEffect(() => {
    if (mode === 'preview') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON') {
          if (e.code === 'Space') e.preventDefault();
          return;
        }
        e.preventDefault();
        triggerFlap();
      }
    };
    window.addEventListener('keydown', onKeyDown, { passive: false });
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, triggerFlap]);

  // Main requestAnimationFrame loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = LOGICAL_WIDTH * dpr;
    canvas.height = LOGICAL_HEIGHT * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let lastTime = performance.now();
    let rafId = 0;

    const drawCloud = (c: Cloud) => {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.scale(c.scale, c.scale);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.86)';
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.arc(22, -8, 26, 0, Math.PI * 2);
      ctx.arc(48, 0, 20, 0, Math.PI * 2);
      ctx.arc(24, 10, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    const drawPipe = (pipe: Pipe, isTarget: boolean, isPassed: boolean) => {
      const topHeight = pipe.gapY - pipe.gapHeight / 2;
      const bottomY = pipe.gapY + pipe.gapHeight / 2;
      const bottomHeight = LOGICAL_HEIGHT - GROUND_HEIGHT - bottomY;

      const stretch = modeRef.current !== 'preview' ? isFinalStretch(pipe.number, targetRef.current) : 0;
      const isFinalThree = stretch === 1 || stretch === 2;
      const bodyMain = isTarget ? '#d97706' : isFinalThree ? '#b45309' : '#0f766e';
      const bodyLight = isTarget ? '#f59e0b' : isFinalThree ? '#d97706' : '#14b8a6';
      const bodyDark = isTarget ? '#92400e' : isFinalThree ? '#78350f' : '#0d524c';
      const lipHeight = 28;
      const lipOverhang = 6;

      const w = pipe.width;
      const drawSegment = (y: number, h: number, lipAtBottom: boolean) => {
        if (h <= 0) return;
        const grad = ctx.createLinearGradient(pipe.x, 0, pipe.x + w, 0);
        grad.addColorStop(0, bodyLight);
        grad.addColorStop(0.28, bodyMain);
        grad.addColorStop(0.75, bodyMain);
        grad.addColorStop(1, bodyDark);

        ctx.fillStyle = grad;
        ctx.fillRect(pipe.x, y, w, h);

        // Specular stripe
        ctx.fillStyle = 'rgba(255,255,255,0.2)';
        ctx.fillRect(pipe.x + 10, y, 7, h);

        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(pipe.x, y, w, h);

        // Cap lip
        const lipY = lipAtBottom ? y + h - lipHeight : y;
        const capGrad = ctx.createLinearGradient(pipe.x - lipOverhang, 0, pipe.x + w + lipOverhang, 0);
        capGrad.addColorStop(0, bodyLight);
        capGrad.addColorStop(0.3, bodyMain);
        capGrad.addColorStop(1, bodyDark);
        ctx.fillStyle = capGrad;
        ctx.beginPath();
        ctx.roundRect(pipe.x - lipOverhang, lipY, w + lipOverhang * 2, lipHeight, 6);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.fillRect(pipe.x + 6, lipY + 3, 8, lipHeight - 6);
      };

      drawSegment(0, topHeight, true);
      drawSegment(bottomY, bottomHeight, false);

      // Pillar target line ribbon for the chosen target pillar
      if (isTarget) {
        ctx.save();
        ctx.setLineDash([6, 6]);
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(pipe.x + w / 2, topHeight);
        ctx.lineTo(pipe.x + w / 2, bottomY);
        ctx.stroke();
        ctx.restore();

        // Small crisp flag label above bottom cap
        ctx.save();
        ctx.font = '700 11px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#fef3c7';
        ctx.fillText('GOAL', pipe.x + w / 2, bottomY + 18);
        ctx.restore();
      } else {
        // Subtle engraved number on lower pipe cap
        ctx.save();
        ctx.font = '600 11px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = isPassed ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.9)';
        ctx.fillText(String(pipe.number), pipe.x + w / 2, bottomY + 18);
        ctx.restore();
      }
    };

    const drawBird = (x: number, y: number, rotation: number, wingPhase: number, isDead: boolean) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rotation);

      // Soft contact glow under body
      ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
      ctx.beginPath();
      ctx.ellipse(0, 17, 15, 4, 0, 0, Math.PI * 2);
      ctx.fill();

      // Tail feathers
      ctx.fillStyle = '#d97706';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-14, -2);
      ctx.lineTo(-26, -8);
      ctx.lineTo(-24, 5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Body
      const bodyGrad = ctx.createRadialGradient(-4, -6, 3, 0, 0, 22);
      bodyGrad.addColorStop(0, '#fde047');
      bodyGrad.addColorStop(0.65, '#f59e0b');
      bodyGrad.addColorStop(1, '#d97706');
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.ellipse(0, 0, 20, 15.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Cream belly
      ctx.fillStyle = '#fef9c3';
      ctx.beginPath();
      ctx.ellipse(-2, 7.5, 11.5, 6.5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Animated wing
      const wingLift = Math.sin(wingPhase) * 6;
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.ellipse(-6, 1 + wingLift * 0.45, 10, 6.5, -0.25 + wingLift * 0.05, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Eye
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(8.5, -5.5, 6.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      if (isDead) {
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(6.5, -7.5);
        ctx.lineTo(11, -3.5);
        ctx.moveTo(11, -7.5);
        ctx.lineTo(6.5, -3.5);
        ctx.stroke();
      } else {
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(10.5, -5.2, 2.7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(11.3, -6.2, 1, 0, Math.PI * 2);
        ctx.fill();
      }

      // Beak
      ctx.fillStyle = '#ea580c';
      ctx.beginPath();
      ctx.moveTo(15, -1);
      ctx.lineTo(27, 2.5);
      ctx.lineTo(15, 7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.restore();
    };

    const drawBackground = (groundOffset: number, time: number) => {
      // Crisp daylight sky gradient
      const sky = ctx.createLinearGradient(0, 0, 0, LOGICAL_HEIGHT - GROUND_HEIGHT);
      sky.addColorStop(0, '#bae6fd');
      sky.addColorStop(0.55, '#e0f2fe');
      sky.addColorStop(1, '#fef9c3');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT - GROUND_HEIGHT);

      // Soft warm sun disc
      const sunX = 352;
      const sunY = 98 + Math.sin(time * 0.4) * 3;
      const sunHalo = ctx.createRadialGradient(sunX, sunY, 12, sunX, sunY, 82);
      sunHalo.addColorStop(0, 'rgba(254, 240, 138, 0.92)');
      sunHalo.addColorStop(0.45, 'rgba(253, 224, 71, 0.25)');
      sunHalo.addColorStop(1, 'rgba(253, 224, 71, 0)');
      ctx.fillStyle = sunHalo;
      ctx.beginPath();
      ctx.arc(sunX, sunY, 82, 0, Math.PI * 2);
      ctx.fill();

      // Clouds
      for (const c of gameRef.current.clouds) {
        drawCloud(c);
      }

      // Distant soft hills
      const hillBase = LOGICAL_HEIGHT - GROUND_HEIGHT;
      ctx.fillStyle = '#b9e4d3';
      ctx.beginPath();
      ctx.moveTo(0, hillBase);
      for (let x = -80; x <= LOGICAL_WIDTH + 120; x += 120) {
        const offsetX = x - ((groundOffset * 0.16) % 120);
        ctx.quadraticCurveTo(offsetX + 60, hillBase - 78, offsetX + 120, hillBase);
      }
      ctx.lineTo(LOGICAL_WIDTH, hillBase);
      ctx.closePath();
      ctx.fill();

      // Midground rolling greenery
      ctx.fillStyle = '#7dd3b5';
      ctx.beginPath();
      ctx.moveTo(0, hillBase);
      for (let x = -60; x <= LOGICAL_WIDTH + 100; x += 90) {
        const offsetX = x - ((groundOffset * 0.32) % 90);
        ctx.quadraticCurveTo(offsetX + 45, hillBase - 42, offsetX + 90, hillBase);
      }
      ctx.lineTo(LOGICAL_WIDTH, hillBase);
      ctx.closePath();
      ctx.fill();
    };

    const drawGround = (groundOffset: number) => {
      const y = LOGICAL_HEIGHT - GROUND_HEIGHT;
      // Top turf strip
      ctx.fillStyle = '#10b981';
      ctx.fillRect(0, y, LOGICAL_WIDTH, 18);

      // Diagonal grass chevrons
      ctx.fillStyle = '#059669';
      const stripeW = 28;
      const shift = groundOffset % stripeW;
      for (let x = -stripeW; x < LOGICAL_WIDTH + stripeW; x += stripeW) {
        ctx.beginPath();
        ctx.moveTo(x - shift, y);
        ctx.lineTo(x - shift + 12, y);
        ctx.lineTo(x - shift + 4, y + 18);
        ctx.lineTo(x - shift - 8, y + 18);
        ctx.closePath();
        ctx.fill();
      }

      // Soil layers
      const soilGrad = ctx.createLinearGradient(0, y + 18, 0, LOGICAL_HEIGHT);
      soilGrad.addColorStop(0, '#e5d3b3');
      soilGrad.addColorStop(0.28, '#d4b88d');
      soilGrad.addColorStop(1, '#b89668');
      ctx.fillStyle = soilGrad;
      ctx.fillRect(0, y + 18, LOGICAL_WIDTH, GROUND_HEIGHT - 18);

      // Subtle horizon border
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(LOGICAL_WIDTH, y);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(15, 23, 42, 0.25)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, y + 18);
      ctx.lineTo(LOGICAL_WIDTH, y + 18);
      ctx.stroke();
    };

    const tick = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      const g = gameRef.current;
      const currentMode = modeRef.current;
      g.time += dt;

      // Update clouds always for alive sky
      for (const c of g.clouds) {
        c.x -= c.speed * dt;
        if (c.x < -80) c.x = LOGICAL_WIDTH + 60;
      }

      const speed =
        currentMode === 'playing' && !g.dead && !g.won
          ? getPipeSpeed(g.score, targetRef.current, betAmountRef.current)
          : currentMode === 'preview' || currentMode === 'ready'
            ? 78
            : currentMode === 'countdown'
              ? 36
              : 0;
      g.groundOffset += speed * dt;

      if (currentMode === 'countdown' || g.won) {
        g.birdY = g.won ? g.birdY + Math.sin(g.time * 4.5) * 0.45 : 248 + Math.sin(g.time * 4.2) * 10;
        g.birdRotation = Math.cos(g.time * 4.2) * 0.08;
        g.wingPhase += dt * (g.won ? 14 : 12);
      } else if (currentMode === 'preview' || currentMode === 'ready') {
        g.birdY = 248 + Math.sin(g.time * 3.1) * 14;
        g.birdRotation = Math.cos(g.time * 3.1) * 0.14;
        g.wingPhase += dt * 11;

        for (const pipe of g.pipes) {
          pipe.x -= speed * dt;
        }
        if (g.pipes.length > 0 && g.pipes[0].x + g.pipes[0].width < -20) {
          g.pipes.shift();
          const lastPipe = g.pipes[g.pipes.length - 1];
          const gapHeight = 156;
          const minGapY = 92 + gapHeight / 2;
          const maxGapY = LOGICAL_HEIGHT - GROUND_HEIGHT - 86 - gapHeight / 2;
          g.pipes.push({
            id: g.nextPipeNumber,
            x: lastPipe.x + PREVIEW_PIPE_SPACING,
            width: getPipeWidth(betAmountRef.current),
            gapY: minGapY + Math.random() * (maxGapY - minGapY),
            gapHeight,
            passed: false,
            number: g.nextPipeNumber,
          });
          g.nextPipeNumber += 1;
        }
      } else if (currentMode === 'playing' && !g.dead && !g.won) {
        g.birdVy += GRAVITY * dt;
        g.birdY += g.birdVy * dt;
        g.wingPhase += dt * (g.birdVy < 0 ? 18 : 8);

        const targetRot = Math.max(-0.48, Math.min(1.12, g.birdVy / 430));
        g.birdRotation += (targetRot - g.birdRotation) * Math.min(1, dt * 12);

        // Move pipes & recycle
        for (const pipe of g.pipes) {
          pipe.x -= speed * dt;
          if (!pipe.passed && pipe.x + pipe.width / 2 < BIRD_X) {
            pipe.passed = true;
            g.score += 1;
            setHudScore(g.score);
            onScoreRef.current?.(g.score);

            if (g.score >= targetRef.current && !g.celebrated) {
              g.celebrated = true;
              g.won = true;
              g.birdVy = 0;
              targetBannerRef.current = 3.0;
              setShowTargetBanner(true);
              playMilestoneSound(mutedRef.current);
              spawnBurst(
                BIRD_X,
                g.birdY,
                42,
                ['#f59e0b', '#fde047', '#10b981', '#0ea5e9', '#ffffff'],
                'rect'
              );
              onGoalReachedRef.current?.(g.score);
              break;
            } else {
              playPointSound(mutedRef.current);
            }
          }
        }

        if (!g.won && g.pipes.length > 0 && g.pipes[0].x + g.pipes[0].width < -24) {
          g.pipes.shift();
          const lastPipe = g.pipes[g.pipes.length - 1];
          const nextNum = g.nextPipeNumber;
          const activeBet = betAmountRef.current;
          const gapHeight = getGapHeight(nextNum, targetRef.current, activeBet);
          const minGapY = 92 + gapHeight / 2;
          const maxGapY = LOGICAL_HEIGHT - GROUND_HEIGHT - 86 - gapHeight / 2;
          g.pipes.push({
            id: nextNum,
            x: lastPipe.x + getNextPipeSpacing(activeBet, nextNum),
            width: getPipeWidth(activeBet),
            gapY: minGapY + Math.random() * (maxGapY - minGapY),
            gapHeight,
            passed: false,
            number: nextNum,
          });
          g.nextPipeNumber += 1;
        }

        if (!g.won) {
          // Collision detection (fair hitbox inset)
          const groundY = LOGICAL_HEIGHT - GROUND_HEIGHT;
          let collided = g.birdY + BIRD_RADIUS >= groundY;
          if (g.birdY - BIRD_RADIUS < 0) {
            g.birdY = BIRD_RADIUS;
            g.birdVy = 0;
          }

          if (!collided) {
            const hitRadius = BIRD_RADIUS - 3;
            for (const pipe of g.pipes) {
              const withinX = BIRD_X + hitRadius > pipe.x + 2 && BIRD_X - hitRadius < pipe.x + pipe.width - 2;
              if (withinX) {
                const topEdge = pipe.gapY - pipe.gapHeight / 2;
                const bottomEdge = pipe.gapY + pipe.gapHeight / 2;
                if (g.birdY - hitRadius < topEdge || g.birdY + hitRadius > bottomEdge) {
                  collided = true;
                  break;
                }
              }
            }
          }

          if (collided) {
            g.dead = true;
            g.hitFlash = 1;
            playCrashSound(mutedRef.current);
            spawnBurst(BIRD_X, g.birdY, 16, ['#f59e0b', '#fbbf24', '#ef4444', '#ffffff'], 'circle');
            if (g.birdY + BIRD_RADIUS > groundY) {
              g.birdY = groundY - BIRD_RADIUS;
            }
            onCrashRef.current?.(g.score);
          }
        }
      } else if (g.dead) {
        const groundY = LOGICAL_HEIGHT - GROUND_HEIGHT;
        if (g.birdY + BIRD_RADIUS < groundY) {
          g.birdVy += GRAVITY * dt;
          g.birdY = Math.min(groundY - BIRD_RADIUS, g.birdY + g.birdVy * dt);
          g.birdRotation = Math.min(1.35, g.birdRotation + dt * 5);
        }
      }

      if (g.hitFlash > 0) {
        g.hitFlash = Math.max(0, g.hitFlash - dt * 4);
      }

      if (targetBannerRef.current > 0) {
        targetBannerRef.current = Math.max(0, targetBannerRef.current - dt);
        if (targetBannerRef.current === 0) {
          setShowTargetBanner(false);
        }
      }

      // Update particles
      g.particles = g.particles.filter((p) => {
        p.life += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 460 * dt;
        return p.life < p.maxLife;
      });

      // Render frame
      ctx.clearRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
      drawBackground(g.groundOffset, g.time);

      for (const pipe of g.pipes) {
        drawPipe(pipe, pipe.number === targetRef.current, pipe.passed);
      }

      drawGround(g.groundOffset);

      // Draw particles
      for (const p of g.particles) {
        const alpha = 1 - p.life / p.maxLife;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        if (p.shape === 'rect') {
          ctx.translate(p.x, p.y);
          ctx.rotate(p.life * 8);
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.65);
        } else {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      drawBird(BIRD_X, g.birdY, g.birdRotation, g.wingPhase, g.dead);

      if (g.hitFlash > 0) {
        ctx.fillStyle = `rgba(255, 255, 255, ${g.hitFlash * 0.65})`;
        ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [spawnBurst]);

  const targetReached = hudScore >= targetPillars && targetPillars > 0;

  return (
    <div className={`relative w-full overflow-hidden rounded-2xl border border-slate-200 bg-sky-100 select-none ${compact ? 'max-w-[420px]' : 'max-w-[440px]'}`}>
      <canvas
        ref={canvasRef}
        onPointerDown={(e) => {
          if (mode === 'playing' || mode === 'ready') {
            e.preventDefault();
            triggerFlap();
          }
        }}
        className={`block h-auto w-full touch-none ${mode === 'playing' || mode === 'ready' ? 'cursor-pointer' : ''}`}
        aria-label="Flappy Bird HTML5 game canvas"
      />

      {/* Minimal live HUD overlay only during active play or countdown */}
      {(mode === 'playing' || mode === 'countdown' || mode === 'ended') && (
        <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between p-4">
          <div className="rounded-lg bg-slate-900/75 px-3 py-1.5 text-white backdrop-blur-sm">
            <div className="font-mono text-2xl font-bold leading-none tabular-nums">
              {hudScore}
              <span className="ml-1 text-sm font-medium text-white/70">/ {targetPillars}</span>
            </div>
          </div>

          {onToggleMute && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleMute();
              }}
              aria-label={muted ? 'Unmute sound' : 'Mute sound'}
              className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900/70 text-white transition-colors hover:bg-slate-900"
            >
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
          )}
        </div>
      )}

      {/* 4-3-2-1 countdown overlay */}
      {mode === 'countdown' && countdownValue !== null && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-slate-900/20 p-6 text-center">
          <div
            key={countdownValue}
            className="animate-modal-in flex flex-col items-center justify-center rounded-3xl bg-white/95 px-10 py-7 shadow-xl"
          >
            <span className="font-mono text-7xl font-extrabold leading-none text-emerald-600 tabular-nums">
              {countdownValue}
            </span>
            <span className="mt-2 text-xs font-semibold text-slate-600">
              Get ready to fly
            </span>
          </div>
        </div>
      )}

      {/* Celebratory green banner when target pillar is crossed */}
      {mode === 'playing' && showTargetBanner && targetReached && (
        <div className="pointer-events-none absolute inset-x-4 top-16 flex justify-center">
          <div className="animate-modal-in rounded-xl bg-emerald-600 px-4 py-2 text-center text-sm font-bold text-white shadow-lg">
            You Won! {prizeLabel ? `+${prizeLabel}` : 'Target crossed!'}
          </div>
        </div>
      )}

      {/* Ready prompt overlay */}
      {mode === 'ready' && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-slate-900/15 p-6 text-center">
          <div className="rounded-2xl bg-white/95 px-6 py-5 shadow-lg">
            <p className="font-display text-xl font-bold text-slate-900">Ready to fly</p>
            <p className="mt-1 text-sm text-slate-600">
              Cross <span className="font-mono font-semibold text-slate-900 tabular-nums">{targetPillars}</span> pillars to win{' '}
              <span className="font-mono font-semibold text-emerald-700 tabular-nums">{prizeLabel}</span>
            </p>
            {isHighStakesBet(betAmount) && (
              <p className="mt-1.5 text-xs font-semibold text-amber-700">
                High Stakes · Wider pillars & faster speed
              </p>
            )}
            <p className="mt-3 text-xs font-medium text-slate-500">Tap canvas or press Space to start</p>
          </div>
        </div>
      )}
    </div>
  );
}
