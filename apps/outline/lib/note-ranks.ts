export const NOTE_RANK_STEP = 1024;
export const MIN_RANK = -2_147_483_648;
export const MAX_RANK = 2_147_483_647;

export function rankBetween(left: number | null, right: number | null, space = NOTE_RANK_STEP) {
  if (right === null) return left === null ? 0 : left + space <= MAX_RANK ? left + space : null;
  if (left === null) return right - space >= MIN_RANK ? right - space : null;
  return right - left > 1 ? left + Math.floor((right - left) / 2) : null;
}

export function rebalanceRankStep(count: number, appendSpace = NOTE_RANK_STEP) {
  return Math.min(NOTE_RANK_STEP, Math.floor((MAX_RANK - appendSpace) / Math.max(1, count - 1)));
}
