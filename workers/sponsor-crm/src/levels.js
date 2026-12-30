// levels.js — a player's level, from every point they've earned in the daily crossword and Kana Wordle.
// Level 2 takes 50 points, and each level after that 25 more than the one before.
const FIRST = 50, MORE = 25;
export const needFor = (level) => FIRST + MORE * (level - 1);
// → { level, into: points since reaching it, need: points it takes to the next one }
export function levelOf(points) {
  let level = 1, into = Math.max(0, Math.floor(Number(points) || 0));
  while (into >= needFor(level)) { into -= needFor(level); level++; }
  return { level, into, need: needFor(level) };
}
