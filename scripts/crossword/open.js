// open.js — puzzles written ahead of time are sealed in the repo, so nobody reads next month's answers
// (cli.mjs seal). Days are unsealed a week before they come out, so this is rarely needed: it's for one
// that isn't yet, like when a daily run was missed. The sponsor Worker opens it (workers/sponsor-crm/src/sealed.js).
const OPEN = 'https://sponsor-crm.jared-65b.workers.dev/public/crossword';
export async function opened(file, what, id) {
  if (!file.ct) return file;
  const res = await fetch(`${OPEN}/${what}?${what === 'day' ? 'date' : 'id'}=${encodeURIComponent(id)}`);
  if (!res.ok) throw new Error(`${what} ${id}: ${res.status}`);
  return res.json();
}
export async function bonusPuzzle(id) {
  const res = await fetch(`../../data/crossword/bonus/${id}.json`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${id}: ${res.status}`);
  const r = await opened(await res.json(), 'bonus', id);
  return r.puzzle || r;
}
