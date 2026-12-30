// A one-off check that the card room can draw on Cloudflare itself (temporary)
import { CardRoom as Room } from '../../../workers/sponsor-crm/src/card-room.js';
export class CardRoom extends Room { async fetch(r) { try { return new Response(await this.card(await r.json()), { headers: { 'Content-Type': 'image/png' } }); } catch (e) { return new Response(String(e && e.stack), { status: 500 }); } } }
const pics = ['shrine-gate-1100', 'hako-matrix-1200', 'shrine-gate-1800'];
const rows = (n) => Array.from({ length: 10 }, (_, i) => ({ id: `u${i}${n}`, name: ['さくら', 'おにぎり侍', 'kotoba_ken'][i % 3] + i, rank: i + 1, note: `Level ${10 - i}`, value: String(900 - i * 70), unit: 'points', face: null, banner: i % 2 ? null : { url: `https://www.jareddesu.com/images/photos/${pics[(i / 2) % 3]}.webp` } }));
export default { async fetch(request, env) {
  const n = new URL(request.url).searchParams.get('n') || '0';
  return env.CARDS.get(env.CARDS.idFromName('cards')).fetch('https://cards.invalid/', { method: 'POST', body: JSON.stringify({ kind: 'board', title: '今月の順位', day: 'December', right: ['10 players'], rows: rows(n), more: Number(n) }) });
} };
