// The bots' real answers, for staging's pretend Discord (discord.html): this runs the Worker's own code on
// an in-memory database with made-up players, and prints what each bot says to someone at each stage.
//   node .github/staging/replies.mjs > replies.json
import { world, player, solve, command, PUBLIC_KEY, HOOK } from '../../workers/sponsor-crm/test/helpers.mjs';

const { default: app } = await import('../../workers/sponsor-crm/src/index.js');
const { chicagoDate } = await import('../../workers/sponsor-crm/src/board.js');
const ME = '700000000000000001', DAY = chicagoDate();
const PATHS = { bot: '/discord/interactions', tools: '/discord/tools' };

function setting({ linked, played, on, others = true }) {
  const w = world({ hook: HOOK });
  w.env.DISCORD_TOOLS_PUBLIC_KEY = PUBLIC_KEY;
  if (others) {
    solve(w.env, player(w.env, { name: 'aiko', discord: '700000000000000011', member: 1 }), `${DAY}-beginner-mini`, { seconds: 71, points: 16 });
    solve(w.env, player(w.env, { name: 'ben', discord: '700000000000000012', member: 1 }), `${DAY}-beginner-mini`, { seconds: 128, points: 11, revealed: 2 });
  }
  if (linked) {
    const id = player(w.env, { name: 'you', discord: ME, optIn: on ? 1 : 0, member: 1 });
    if (played) solve(w.env, id, `${DAY}-beginner-mini`, { seconds: 95, points: 16 });
  }
  return w;
}
const out = {};
for (const [bot, path] of Object.entries(PATHS)) {
  const say = async (w, name, press) => {
    const r = await command(app, w.env, name, [], press ? { user: ME, path, type: 3, data: { custom_id: press, component_type: 2 } } : { user: ME, path });
    return { type: r.type, ...r.data };
  };
  const unlinked = {}, off = { linked: true, played: true }, on = { ...off, on: true };
  out[bot] = {
    'mystats:unlinked': await say(setting(unlinked), 'mystats'),
    'mystats:linked': await say(setting({ linked: true }), 'mystats'),
    'mystats:played': await say(setting(off), 'mystats'),
    'mystats:on': await say(setting(on), 'mystats'),
    'leaderboard:empty': await say(setting({ others: false }), 'leaderboard'),
    'leaderboard:off': await say(setting(unlinked), 'leaderboard'),
    'leaderboard:on': await say(setting(on), 'leaderboard'),
    'join:unlinked': await say(setting(unlinked), '', 'board:join'),
    'join:linked': await say(setting(off), '', 'board:join'),
    'leave:linked': await say(setting(on), '', 'board:leave'),
  };
}
process.stdout.write(JSON.stringify(out));
