/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Target, Zap, RotateCcw, Trophy, Activity } from 'lucide-react';
import confetti from 'canvas-confetti';
import { TimingResult, GameState, JumpPoint } from './types';
import { COLORS, GAME_CONFIG } from './constants';

// Simple Web Audio Synthesizer for zero-asset audio
class SoundEngine {
  private ctx: AudioContext | null = null;

  init() {
    if (!this.ctx) this.ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
  }

  play(freq: number, type: OscillatorType = 'sine', duration = 0.1, volume = 0.1) {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
    gain.gain.setValueAtTime(volume, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();
    osc.stop(this.ctx.currentTime + duration);
  }

  perfect() { this.play(880, 'sine', 0.15, 0.15); }
  near() { this.play(440, 'sine', 0.1, 0.1); }
  miss() { this.play(110, 'sawtooth', 0.3, 0.1); }
  jump() { this.play(660, 'sine', 0.05, 0.05); }
}

const sounds = new SoundEngine();

export default function App() {
  const [gameState, setGameState] = useState<GameState>({
    score: 0,
    streak: 0,
    bestStreak: 0,
    isGameOver: false,
    lastTiming: 'NONE',
    lastTimingDiff: 0,
    difficulty: 0,
  });

  const [gameStarted, setGameStarted] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const requestRef = useRef<number>(null);
  const lastTimeRef = useRef<number>(0);
  
  // Game state refs for the loop
  const worldX = useRef(0);
  const jumpPoints = useRef<JumpPoint[]>([]);
  const playerY = useRef(0);
  const playerVelocity = useRef(0);
  const isJumping = useRef(false);
  const lastJumpTime = useRef(0);

  const initGame = useCallback(() => {
    worldX.current = 0;
    playerY.current = 0;
    playerVelocity.current = 0;
    isJumping.current = false;
    jumpPoints.current = Array.from({ length: 10 }, (_, i) => ({
      id: Math.random().toString(36).substr(2, 9),
      x: (i + 1) * GAME_CONFIG.PLATFORM_SPACING,
      isPassed: false,
      timingWindow: GAME_CONFIG.JUMP_WINDOW_PERFECT,
    }));
    setGameState(prev => ({
      ...prev,
      score: 0,
      streak: 0,
      isGameOver: false,
      lastTiming: 'NONE',
      difficulty: 0,
    }));
  }, []);

  const handleJump = useCallback(() => {
    if (gameState.isGameOver || !gameStarted) return;
    
    sounds.init();
    sounds.jump();

    const now = performance.now();
    const deltaTime = Math.max(0, (now - lastTimeRef.current) / 1000);
    const currentSpeed = GAME_CONFIG.BASE_SPEED * (1 + gameState.difficulty * 0.5);
    const currentX = worldX.current + (currentSpeed * deltaTime) + GAME_CONFIG.PLAYER_X;
    
    // Find the closest jump point - range matches the NEAR window (150ms)
    // 150ms at currentSpeed = (150 / 1000) * currentSpeed
    const detectionRangePx = (GAME_CONFIG.JUMP_WINDOW_NEAR / 1000) * currentSpeed;
    const closest = jumpPoints.current.find(p => !p.isPassed && Math.abs(p.x - currentX) < detectionRangePx);
    
    if (closest) {
      const diffPx = closest.x - currentX;
      const diffMs = (diffPx / currentSpeed) * 1000;
      const absDiff = Math.abs(diffMs);

      let result: TimingResult = 'MISS';
      if (absDiff <= GAME_CONFIG.JUMP_WINDOW_PERFECT) {
        result = 'PERFECT';
      } else if (absDiff <= GAME_CONFIG.JUMP_WINDOW_NEAR) {
        result = 'NEAR';
      }

      // If it's a MISS but we are still quite far (e.g. > 100ms), 
      // maybe we shouldn't fail the player yet? 
      // For "Perfect Frame Jump", we'll keep it strict but tighten the detection.
      
      closest.isPassed = true;
      
      setGameState(prev => {
        const newStreak = result === 'PERFECT' ? prev.streak + 1 : (result === 'NEAR' ? prev.streak : 0);
        const newScore = result === 'PERFECT' ? prev.score + 100 : (result === 'NEAR' ? prev.score + 50 : prev.score);
        
        if (result === 'PERFECT') {
          sounds.perfect();
          if (newStreak % 5 === 0) confetti({ particleCount: 50, spread: 60, origin: { y: 0.6 } });
          
          const canvas = canvasRef.current;
          if (canvas) {
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.fillStyle = 'rgba(0, 255, 0, 0.1)';
              ctx.fillRect(0, 0, canvas.width, canvas.height);
            }
          }
        } else if (result === 'NEAR') {
          sounds.near();
        } else {
          sounds.miss();
        }

        return {
          ...prev,
          score: newScore,
          streak: newStreak,
          bestStreak: Math.max(prev.bestStreak, newStreak),
          lastTiming: result,
          lastTimingDiff: diffMs,
          isGameOver: result === 'MISS',
          difficulty: Math.min(1, prev.difficulty + 0.05),
        };
      });

      if (result !== 'MISS') {
        playerVelocity.current = -800;
        isJumping.current = true;
      }
    } else {
      // Jumped with no target nearby - just a normal jump
      if (!isJumping.current) {
        playerVelocity.current = -800;
        isJumping.current = true;
      }
    }
  }, [gameState.isGameOver, gameStarted]);

  const update = useCallback((time: number) => {
    if (lastTimeRef.current !== undefined) {
      const deltaTime = (time - lastTimeRef.current) / 1000;
      if (deltaTime > 0.1) { // Cap delta time to prevent huge jumps
        lastTimeRef.current = time;
        requestRef.current = requestAnimationFrame(update);
        return;
      }

      if (!gameState.isGameOver && gameStarted) {
        const speed = GAME_CONFIG.BASE_SPEED * (1 + gameState.difficulty * 0.5);
        worldX.current += speed * deltaTime;

        // Physics
        if (isJumping.current) {
          playerY.current += playerVelocity.current * deltaTime;
          playerVelocity.current += 2000 * deltaTime; // Gravity

          if (playerY.current >= 0) {
            playerY.current = 0;
            playerVelocity.current = 0;
            isJumping.current = false;
          }
        }

        // Check for missed points
        const currentX = worldX.current + GAME_CONFIG.PLAYER_X;
        jumpPoints.current.forEach(p => {
          // Only trigger miss if we are well past the NEAR window (150ms)
          const missThreshold = (GAME_CONFIG.JUMP_WINDOW_NEAR / 1000) * speed;
          if (!p.isPassed && currentX > p.x + missThreshold) {
            p.isPassed = true;
            setGameState(prev => ({ ...prev, isGameOver: true, lastTiming: 'MISS' }));
            sounds.miss();
          }
        });

        // Generate new points
        if (jumpPoints.current[jumpPoints.current.length - 1].x - currentX < 2000) {
          const lastX = jumpPoints.current[jumpPoints.current.length - 1].x;
          jumpPoints.current.push({
            id: Math.random().toString(36).substr(2, 9),
            x: lastX + GAME_CONFIG.PLATFORM_SPACING,
            isPassed: false,
            timingWindow: Math.max(8, GAME_CONFIG.JUMP_WINDOW_PERFECT * (1 - gameState.difficulty * 0.5)),
          });
        }
      }
    }

    // Render
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        
        const centerY = canvas.height / 2;
        
        // Draw Track
        ctx.strokeStyle = COLORS.muted;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, centerY + 20);
        ctx.lineTo(canvas.width, centerY + 20);
        ctx.stroke();

        // Background Pulse
        if (gameState.streak > 0) {
          const pulse = Math.sin(time / 200) * 0.05;
          ctx.fillStyle = `rgba(255, 255, 255, ${0.02 + pulse})`;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }

        // Draw Jump Points
        jumpPoints.current.forEach(p => {
          const screenX = p.x - worldX.current;
          if (screenX > -100 && screenX < canvas.width + 100) {
            // Target Zone
            ctx.fillStyle = p.isPassed ? COLORS.muted : COLORS.accent;
            ctx.beginPath();
            ctx.arc(screenX, centerY + 20, 5, 0, Math.PI * 2);
            ctx.fill();

            if (!p.isPassed) {
              ctx.strokeStyle = COLORS.accent;
              ctx.setLineDash([5, 5]);
              // Box width matches 150ms NEAR window
              const boxWidth = (GAME_CONFIG.JUMP_WINDOW_NEAR / 1000) * (GAME_CONFIG.BASE_SPEED * (1 + gameState.difficulty * 0.5)) * 2;
              ctx.strokeRect(screenX - boxWidth / 2, centerY - 100, boxWidth, 120);
              ctx.setLineDash([]);
            }
          }
        });

        // Draw Player
        const playerX = GAME_CONFIG.PLAYER_X;
        const drawY = centerY + playerY.current;
        
        ctx.fillStyle = COLORS.ink;
        if (gameState.lastTiming === 'PERFECT') ctx.fillStyle = COLORS.perfect;
        if (gameState.lastTiming === 'NEAR') ctx.fillStyle = COLORS.near;
        
        ctx.shadowBlur = isJumping.current ? 20 : 0;
        ctx.shadowColor = ctx.fillStyle as string;
        
        ctx.fillRect(playerX - 10, drawY - 10, 20, 20);
        ctx.shadowBlur = 0;

        // Motion Trail
        if (isJumping.current) {
          ctx.strokeStyle = ctx.fillStyle as string;
          ctx.globalAlpha = 0.3;
          ctx.beginPath();
          ctx.moveTo(playerX - 30, drawY);
          ctx.lineTo(playerX - 10, drawY);
          ctx.stroke();
          ctx.globalAlpha = 1.0;
        }
      }
    }

    lastTimeRef.current = time;
    requestRef.current = requestAnimationFrame(update);
  }, [gameState.isGameOver, gameState.difficulty, gameStarted, gameState.lastTiming]);

  useEffect(() => {
    requestRef.current = requestAnimationFrame(update);
    return () => {
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
    };
  }, [update]);

  useEffect(() => {
    const handleResize = () => {
      if (canvasRef.current) {
        canvasRef.current.width = window.innerWidth;
        canvasRef.current.height = window.innerHeight;
      }
    };
    window.addEventListener('resize', handleResize);
    handleResize();
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.code === 'Space') {
        // Prevent scrolling
        e.preventDefault();
        
        if (gameStarted && !gameState.isGameOver) {
          handleJump();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [gameStarted, gameState.isGameOver, handleJump]);

  return (
    <div className="relative w-full h-screen font-sans overflow-hidden bg-[#050505]">
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full"
        onClick={() => {
          if (!gameStarted) {
            setGameStarted(true);
            initGame();
          } else if (gameState.isGameOver) {
            initGame();
          } else {
            handleJump();
          }
        }}
      />

      {/* UI Overlay */}
      <div className="absolute inset-0 pointer-events-none flex flex-col justify-between p-8 md:p-12">
        {/* Top Bar */}
        <div className="flex justify-between items-start">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-tighter uppercase italic">Perfect Frame Jump</h1>
            <div className="flex items-center gap-4 text-xs font-mono opacity-50">
              <span className="flex items-center gap-1"><Target size={12} /> STREAK: {gameState.streak}</span>
              <span className="flex items-center gap-1"><Trophy size={12} /> BEST: {gameState.bestStreak}</span>
            </div>
          </div>
          
          <div className="text-right">
            <div className="text-4xl font-mono font-bold tracking-tighter">{gameState.score.toLocaleString()}</div>
            <div className="text-[10px] font-mono opacity-50 uppercase tracking-widest">Total Precision Score</div>
          </div>
        </div>

        {/* Center Feedback */}
        <div className="flex-1 flex items-center justify-center">
          <AnimatePresence mode="wait">
            {!gameStarted && (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.9 }}
                className="text-center space-y-6 pointer-events-auto"
              >
                <div className="space-y-2">
                  <p className="text-sm uppercase tracking-[0.3em] font-light opacity-60">The Mastery of Timing</p>
                  <h2 className="text-6xl md:text-8xl font-bold tracking-tighter uppercase italic">EXACT MOMENT</h2>
                </div>
                <button
                  onClick={() => { setGameStarted(true); initGame(); }}
                  className="px-8 py-4 bg-white text-black text-sm font-bold uppercase tracking-widest hover:bg-opacity-90 transition-all"
                >
                  Initiate Sequence
                </button>
              </motion.div>
            )}

            {gameState.isGameOver && (
              <motion.div
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                className="text-center space-y-8 pointer-events-auto"
              >
                <div className="space-y-2">
                  <h2 className="text-7xl font-bold tracking-tighter text-red-500 uppercase italic">FRAME MISS</h2>
                  <p className="font-mono text-sm uppercase tracking-widest text-red-400/80">
                    {gameState.lastTimingDiff > 0 ? 'TOO EARLY' : 'TOO LATE'}
                  </p>
                  <p className="font-mono text-sm opacity-50">TIMING DEVIATION: {gameState.lastTimingDiff.toFixed(2)}ms</p>
                </div>
                <button
                  onClick={initGame}
                  className="flex items-center gap-2 mx-auto px-6 py-3 border border-white/20 hover:bg-white/10 transition-all text-xs font-bold uppercase tracking-widest"
                >
                  <RotateCcw size={14} /> Recalibrate
                </button>
              </motion.div>
            )}

            {gameState.lastTiming !== 'NONE' && !gameState.isGameOver && (
              <motion.div
                key={gameState.score}
                initial={{ opacity: 0, scale: 1.5, y: -20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, y: 20 }}
                className="absolute"
              >
                <div className={`text-4xl font-bold italic tracking-tighter uppercase ${
                  gameState.lastTiming === 'PERFECT' ? 'text-green-400' : 'text-yellow-400'
                }`}>
                  {gameState.lastTiming}
                </div>
                <div className="text-[10px] font-mono text-center opacity-50">
                  {gameState.lastTimingDiff > 0 ? '+' : ''}{gameState.lastTimingDiff.toFixed(1)}ms
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Bottom Bar */}
        <div className="flex justify-between items-end">
          <div className="max-w-xs space-y-4">
            {gameStarted && !gameState.isGameOver && (
              <motion.div 
                initial={{ opacity: 0 }}
                animate={{ opacity: 0.5 }}
                className="text-[10px] font-mono uppercase tracking-widest mb-2"
              >
                [Space] to Jump
              </motion.div>
            )}
            <div className="flex items-center gap-2 text-[10px] font-mono opacity-50 uppercase tracking-widest">
              <Activity size={12} /> System Calibration
            </div>
            <div className="h-1 w-48 bg-white/10 rounded-full overflow-hidden">
              <motion.div 
                className="h-full bg-white"
                animate={{ width: `${gameState.difficulty * 100}%` }}
              />
            </div>
          </div>

          <div className="flex gap-8">
            <div className="text-right">
              <div className="text-xs font-mono opacity-50 uppercase">Precision</div>
              <div className="text-xl font-bold">{(100 - Math.min(100, gameState.difficulty * 50)).toFixed(1)}%</div>
            </div>
            <div className="text-right">
              <div className="text-xs font-mono opacity-50 uppercase">Latency</div>
              <div className="text-xl font-bold">0.0ms</div>
            </div>
          </div>
        </div>
      </div>

      {/* Scanline Effect */}
      <div className="absolute inset-0 pointer-events-none opacity-[0.03] bg-[linear-gradient(rgba(18,16,16,0)_50%,rgba(0,0,0,0.25)_50%),linear-gradient(90deg,rgba(255,0,0,0.06),rgba(0,255,0,0.02),rgba(0,0,255,0.06))] bg-[length:100%_2px,3px_100%]" />
    </div>
  );
}
