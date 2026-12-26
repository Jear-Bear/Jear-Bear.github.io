// board-tools.js — what each tool shares on the leaderboards and profiles, and how it reads.
import { rankOf } from '../study-progress.js?v=4';

export const nf = new Intl.NumberFormat('en');
const plural = (n, w) => [nf.format(n), n === 1 ? w : `${w}s`];
const time = (m) => (m >= 60 ? plural(Math.floor(m / 60), 'hour') : plural(m, 'minute'));
const MASTERED = (what) => ['mastered', 'Mastered', (n) => [nf.format(n), what], `Everything you’d remember for ${what === 'kana' ? 'three weeks' : 'two months'} or more.`];
const LEVEL = ['level', 'Level', (n) => [`Lv ${rankOf(n).level}`, `${nf.format(n)} XP`], 'Your rank in the trainer, from XP.'];
const HABITS = [
  ['week', 'This week', (n) => plural(n, 'answer'), 'Answers since Monday.'],
  ['streak', 'Streak', (n) => plural(n, 'day'), 'Days in a row, still going.'],
  ['time', 'Study time', time, 'Time spent in sessions, all in all.']];
const POINTS = [
  ['week', 'This week', (n) => plural(n, 'point'), 'Points from daily puzzles since Monday.'],
  ['month', 'This month', (n) => plural(n, 'point'), 'Points from this month’s daily puzzles.'],
  ['solves', 'All time', (n) => plural(n, 'solve'), 'Daily puzzles solved since joining.']];
// id, name, mark, color, boards [id, name, value → [number, unit], what it means], in words
export const TOOLS = [
  ['kanji', 'Kanji', '漢', '#42602d', [LEVEL, MASTERED('kanji'), ...HABITS], 'level, kanji mastered, streak, answers this week, study time'],
  ['kana', 'Kana', 'あ', '#5b5bd6', [LEVEL, MASTERED('kana'), ...HABITS], 'level, kana mastered, streak, answers this week, study time'],
  ['nandoku', 'Nandoku', '難', '#165e83', [LEVEL, MASTERED('words'), ...HABITS, ['best', 'Best run', (n) => plural(n, 'word'), 'Longest challenge run.']], 'level, words mastered, streak, answers this week, study time, best challenge run'],
  ['crossword', 'Crossword', '十', '#4c6cb3', POINTS, 'points and solves from the daily puzzles'],
  ['wordle', 'Wordle', '語', '#5d8a3a', POINTS, 'points and solves from the daily words'],
  ['jis', 'JIS typing', 'ぬ', '#e4332b', [['best', 'Best streak', (n) => plural(n, 'key'), 'Most right keys in a row.'], ['total', 'Total', (n) => plural(n, 'key'), 'Right keys, all in all.']], 'best streak and total right keys']];
