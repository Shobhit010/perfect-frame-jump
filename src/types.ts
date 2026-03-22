export type TimingResult = 'PERFECT' | 'NEAR' | 'MISS' | 'NONE';

export interface GameState {
  score: number;
  streak: number;
  bestStreak: number;
  isGameOver: boolean;
  lastTiming: TimingResult;
  lastTimingDiff: number; // ms
  difficulty: number; // 0 to 1
}

export interface JumpPoint {
  id: string;
  x: number;
  isPassed: boolean;
  timingWindow: number; // ms
}
