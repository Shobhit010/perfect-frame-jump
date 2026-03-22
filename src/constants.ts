export const COLORS = {
  bg: '#050505',
  ink: '#FFFFFF',
  perfect: '#00FF00',
  near: '#FFFF00',
  miss: '#FF0000',
  accent: '#F27D26',
  muted: 'rgba(255, 255, 255, 0.2)',
};

export const GAME_CONFIG = {
  PLAYER_SIZE: 20,
  PLAYER_X: 200, // Fixed X position, platforms move towards it
  BASE_SPEED: 400, // pixels per second
  JUMP_WINDOW_PERFECT: 60, // +/- 60ms = 120ms total
  JUMP_WINDOW_NEAR: 150, // +/- 150ms = 300ms total
  PLATFORM_SPACING: 800,
};
