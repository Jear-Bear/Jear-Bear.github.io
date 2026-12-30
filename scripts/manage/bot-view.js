// bot-view.js — the Bot tab: the Discord bot's channels, daily posts, scheduled messages and
// online status. Switches and pickers save as soon as they're changed; anything typed is edited
// in the side panel. The Worker side is workers/sponsor-crm/src/bot-admin.js.

import { h, fmtDateTime } from './dom.js';
import { request } from './api.js';
import { button, busy, toast, toastError, openPanel, closePanel } from './ui.js';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const POSTED = { daily: 'Results', 'daily-wordle': 'Kana Wordle results', 'bot-crossword': 'Today’s crossword' };
const clock = (t) => { const [hh, mm] = t.split(':').map(Number); return `${hh % 12 || 12}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'AM' : 'PM'}`; };
const day = (d, opts = { weekday: 'short', month: 'short', day: 'numeric' }) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { ...opts, timeZone: 'UTC' });
const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
const skipText = (v) => { const [n, min] = v.split('/').map(Number); return `skipped: ${n ? `only ${n} ${n === 1 ? 'person' : 'people'} played` : 'nobody played'}, and the minimum was ${min}`; };
export function whenText(m) {
  if (m.repeat === 'once') return `${day(m.date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })} at ${clock(m.time)}`;
  if (m.repeat === 'daily' || m.days.length === 7) return `Every day at ${clock(m.time)}`;
  if (m.days === '06') return `Weekends at ${clock(m.time)}`;
  if (m.days === '12345') return `Weekdays at ${clock(m.time)}`;
  return `Every ${list([...m.days].map((d) => (m.days.length > 2 ? DAYS : DAY_NAMES)[d]))} at ${clock(m.time)}`;
}

export function botView(root) {
  let data = null;
  const save = async (path, body, said) => {
    try { data = await request('PUT', `bot/${path}`, body); if (said) toast(said, { kind: 'ok', ms: 2500 }); } catch (err) { toastError(err); }
    draw();                                          // after a refusal too, so a control never shows what wasn't saved
  };

  // --- pieces ---
  const toggle = (on, label, onchange) => h('label', { class: 'crm-switch' },
    h('input', { type: 'checkbox', role: 'switch', checked: on, 'aria-label': label, onchange: (e) => onchange(e.target.checked) }), h('span', { 'aria-hidden': 'true' }));
  const many = () => data.servers.length > 1;
  const channels = () => data.servers.flatMap((sv) => sv.channels.map((c) => ({ ...c, server: sv })));
  const channel = (id) => channels().find((c) => c.id === id);
  const roles = (channelId) => { const c = channel(channelId); return c ? c.server.roles : []; };
  const roleOf = (id) => data.servers.flatMap((sv) => sv.roles).find((x) => x.id === id);
  const channelName = (id) => { const c = channel(id); return c ? `#${c.name}${many() ? ` in ${c.server.name}` : ''}` : 'a channel that’s gone'; };
  const roleName = (id) => { const x = roleOf(id); return x ? `@${x.name}` : 'a role that’s gone'; };
  function channelSelect(value, { empty, label, ...more }) {
    const el = h('select', { 'aria-label': label, disabled: !channels().length, ...more }, h('option', { value: '' }, channels().length ? empty : 'Not in a server yet'));
    const groups = new Map();
    for (const c of channels()) { const g = [many() && c.server.name, c.group].filter(Boolean).join(' · '); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(h('option', { value: c.id }, `#${c.name}`)); }
    groups.forEach((options, g) => el.append(...(g ? [h('optgroup', { label: g }, options)] : options)));
    if (value && !channel(value)) el.append(h('option', { value }, 'A channel that’s gone'));
    el.value = value || '';
    return el;
  }
  // The roles of the server that channel is in
  function fillRoles(el, channelId, value) {
    const list = roles(channelId);
    el.replaceChildren(h('option', { value: '' }, 'Nobody'), ...list.map((x) => h('option', { value: x.id }, `@${x.name}`)));
    if (value && !list.some((x) => x.id === value) && !roleOf(value)) el.append(h('option', { value }, 'A role that’s gone'));
    el.value = list.some((x) => x.id === value) || (value && !roleOf(value)) ? value : '';
    el.disabled = !list.length;
    return el;
  }
  const roleSelect = (value, channelId, more) => fillRoles(h('select', more), channelId, value);
  // What Discord won't let the bot do in that channel, or null
  function blocked(channelId, role) {
    const c = channel(channelId), x = role && roleOf(role);
    if (!c) return null;
    if (!c.post) return `The bot can’t post in #${c.name} yet. It needs View Channel, Send Messages and Embed Links there.`;
    if (x && !x.mentionable && !c.pingAny) return `The post would show @${x.name}, but nobody would be notified. In Discord, either turn on “Allow anyone to @mention this role” for it, or give the bot the permission “Mention @everyone, @here and All Roles”.`;
    return null;
  }
  const warning = (text) => (text ? h('p', { class: 'crm-note is-warn' }, text) : null);
  const timeInput = (value, label, more) => h('input', { type: 'time', step: 300, value, 'aria-label': label, ...more });
  const field = (label, control, wide) => h('label', { class: ['crm-field', wide && 'is-wide'] }, h('span', { class: 'crm-field-name' }, label), control);

  // --- a post, as Discord would show it, near enough (**bold** and line breaks) ---
  const rich = (text) => String(text || '').split('\n').flatMap((line, i) => [i ? h('br') : null, line.split(/(\*\*[^*]+\*\*)/).map((s) => (/^\*\*.+\*\*$/.test(s) ? h('strong', {}, s.slice(2, -2)) : s.replace(/(^|\s)\*([^*\n]+)\*/g, '$1$2').replace(/\\([\\*_~`|>#[\]()<@:-])/g, '$1')))]);
  // Discord's newer layout (text, pictures and buttons in any order) as the older one's parts
  const parts = (m) => (m.flags ? m.components.map((c) => (c.type === 10 ? h('p', {}, rich(c.content.replace(/^-# /gm, ''))) : c.type === 12 ? c.items.map((x) => h('img', { class: 'crm-bot-picture', src: x.media.url, alt: x.description || '' })) : null)) : null);
  const asPost = (m, ping, image) => h('div', { class: 'crm-bot-post' }, m.content || ping ? h('p', {}, ping ? [h('strong', { class: 'crm-bot-ping' }, ping), ' '] : null, rich(m.content)) : null, parts(m), image ? h('img', { class: 'crm-bot-picture', src: image, alt: 'The results card' }) : null,
    (m.embeds || []).map((e) => h('div', { class: 'crm-bot-embed' }, e.title ? h('p', {}, h('strong', {}, e.title)) : null, e.description ? h('p', {}, rich(e.description)) : null,
      (e.fields || []).map((f) => h('p', {}, h('strong', {}, rich(f.name)), h('br'), rich(f.value))))),
    (m.components || []).some((r) => r.type === 1) ? h('p', { class: 'crm-bot-buttons' }, m.components.filter((r) => r.type === 1).flatMap((r) => r.components).map((b) => h('span', {}, b.label))) : null);
  async function preview(post, title, btn) {
    const r = await busy(btn, () => request('GET', `bot/preview?post=${post}`)).catch(() => null);
    if (!r) return;
    openPanel({ label: 'Preview · nothing is sent', title, body: r.message ? [r.few ? h('p', { class: 'crm-note is-warn' }, r.few) : null, asPost(r.message, null, r.image), r.picture ? h('p', { class: 'crm-note is-muted' }, 'The picture of these results isn’t drawn yet. If it’s ready when they’re posted, it takes the place of the lists.') : null] : h('p', { class: 'crm-note' }, r.none) });
  }

  // --- the daily posts ---
  function dailyPost({ title, what, on, key, controls, post, stop }) {
    const see = button('Preview', () => preview(post, title, see), { kind: 'chip' });
    return h('li', { class: ['crm-bot-row', !on && 'is-off'] },
      toggle(on, title, (v) => save('settings', { [key]: v }, `${title}: ${v ? 'on' : 'off'}`)),
      h('div', { class: 'crm-bot-main' }, h('h3', {}, title), h('p', { class: 'crm-note is-muted' }, what), h('div', { class: 'crm-bot-controls' }, controls), on ? warning(stop) : null), see);
  }
  function dailySection() {
    const s = data.settings;
    const pick = (key, label, empty, said) => channelSelect(s[key], { label, empty, onchange: (e) => save('settings', { [key]: e.target.value || null }, said) });
    const at = (key, label) => timeInput(s[key], label, { onchange: (e) => { if (e.target.value) save('settings', { [key]: e.target.value }, 'Time saved'); } });
    const ping = (key, where, label) => field('Ping', roleSelect(s[key], where, { 'aria-label': `Role to ping for ${label}`, onchange: (e) => save('settings', { [key]: e.target.value || null }, 'Ping saved') }));
    const least = h('input', { type: 'number', min: 1, max: 50, step: 1, value: s.minPlayers, 'aria-describedby': 'bot-least', onchange: () => save('settings', { minPlayers: Number(least.value) }, 'Minimum saved') });
    const crossword = s.crosswordChannel || s.channel, apart = s.wordleChannel && s.wordleChannel !== s.channel;
    return h('section', { class: 'crm-section' }, h('h2', { class: 'crm-section-title' }, 'Daily posts'),
      h('ul', { class: 'crm-bot-list' },
        dailyPost({ title: 'Today’s crossword', what: 'The day’s theme, a warm-up clue and buttons to play.', on: s.crosswordOn, key: 'crosswordOn', post: 'crossword', stop: blocked(crossword, s.role),
          controls: [field('Channel', pick('crosswordChannel', 'Channel for today’s crossword', s.channel ? 'Same as the results' : 'Pick a channel', 'Channel saved')), field('Time', at('crosswordAt', 'Time for today’s crossword')), ping('role', crossword, 'today’s crossword')] }),
        dailyPost({ title: 'Crossword results', what: 'Yesterday’s results and streaks. Last week’s points on Mondays, season winners on the 1st.', on: s.resultsOn, key: 'resultsOn', post: 'results', stop: blocked(s.channel, s.resultsRole),
          controls: [field('Channel', pick('channel', 'Channel for the results', 'Pick a channel', 'Channel saved')), field('Time', at('resultsAt', 'Time for the results')), ping('resultsRole', s.channel, 'the results')] }),
        dailyPost({ title: 'Kana Wordle results', what: 'Goes out at the same time as the crossword results.', on: s.wordleOn, key: 'wordleOn', post: 'wordle', stop: apart ? blocked(s.wordleChannel, s.wordleRole) : null,
          controls: [field('Channel', pick('wordleChannel', 'Channel for the Kana Wordle results', 'In the crossword results post', 'Channel saved')), apart ? ping('wordleRole', s.wordleChannel, 'the Kana Wordle results') : null] })),
      h('div', { class: 'crm-bot-least' }, h('label', {}, 'Post results only if at least ', least, s.minPlayers === 1 ? ' person played' : ' people played'),
        h('p', { class: 'crm-note is-muted', id: 'bot-least' }, `${s.live ? '' : 'This counts in test mode too, for the results post going out the old way. '}It covers both results posts, with the weekly points and season winners in them, and scheduled messages with results or points. Each one counts the people it would show. Today’s crossword always goes out.`)));
  }

  // --- scheduled messages ---
  function editMessage(m, draft) {
    const f = draft || m || { name: '', text: '', card: '', channel: '', role: '', repeat: 'weekly', days: '', date: '', time: '18:00', on: true };
    let dirty = Boolean(draft);
    const name = h('input', { value: f.name, maxlength: 60, placeholder: 'Only you see this' });
    const text = h('textarea', { rows: 7, maxlength: 2000 }, f.text);
    const where = channelSelect(f.channel, { label: 'Channel', empty: 'Pick a channel' });
    const role = roleSelect(f.role, f.channel, {});
    const stop = h('div', { class: 'is-wide' });
    const check = () => stop.replaceChildren(...[warning(blocked(where.value, role.value))].filter(Boolean));
    where.addEventListener('change', () => { fillRoles(role, where.value, role.value); check(); });
    role.addEventListener('change', check); check();
    const insert = h('select', { onchange: () => {
      if (!insert.value) return;
      text.setRangeText(`{{${insert.value}}}`, text.selectionStart, text.selectionEnd, 'end');
      insert.value = ''; dirty = true; text.focus();
    } }, h('option', { value: '' }, 'Pick what to add'), data.inserts.map((x) => h('option', { value: x.id }, x.label)));
    const card = h('select', {}, h('option', { value: '' }, 'None'), data.cards.map((x) => h('option', { value: x.id }, x.label)));
    card.value = f.card || '';
    const repeat = h('select', {}, [['weekly', 'Every week'], ['daily', 'Every day'], ['once', 'Once']].map(([v, l]) => h('option', { value: v }, l)));
    repeat.value = f.repeat;
    const days = DAYS.map((d, i) => h('label', { class: 'crm-check' }, h('input', { type: 'checkbox', value: i, checked: f.days.includes(String(i)) }), ` ${d}`));
    const date = h('input', { type: 'date', value: f.date || '' });
    const time = timeInput(f.time, 'Time');
    const daysField = h('fieldset', { class: 'crm-bot-days' }, h('legend', { class: 'crm-field-name' }, 'Days'), h('div', { class: 'crm-chip-row' }, days));
    const dateField = field('Date', date);
    const show = () => { daysField.hidden = repeat.value !== 'weekly'; dateField.hidden = repeat.value !== 'once'; };
    repeat.addEventListener('change', show); show();
    const err = h('p', { class: 'crm-field-error', role: 'alert' });
    const go = button('Preview', async () => {
      go.disabled = true; err.textContent = '';
      const body = { name: name.value, text: text.value, card: card.value || null, channel: where.value, role: role.value || null, repeat: repeat.value, days: days.map((d) => d.querySelector('input')).filter((i) => i.checked).map((i) => i.value).join(''), date: date.value || null, time: time.value, on: m ? m.on : true };
      try { const r = await request('POST', 'bot/try', { ...body, id: m ? m.id : null }); dirty = false; confirmMessage(m, body, r); } catch (e) { err.textContent = e.message; } finally { go.disabled = false; }
    }, { kind: 'primary' });
    const remove = m && button('Delete', async () => {
      if (!window.confirm(`Delete “${m.name}”? This can’t be undone.`)) return;
      data = await busy(remove, () => request('DELETE', `bot/messages/${m.id}`)); closePanel({ force: true }); toast('Deleted'); draw();
    });
    const body = h('div', { class: 'crm-form-grid', oninput: () => { dirty = true; } },
      field('Message', text, true), field('Add live data at the cursor', insert), field('Card under the message', card), field('Channel', where), field('Ping', role), stop, field('How often', repeat), field('Time (Chicago)', time), dateField, daysField, field('Name', name, true));
    openPanel({ label: 'Scheduled message', title: m ? m.name : 'New message', body: [body, h('p', { class: 'crm-note is-muted' }, 'Live data looks like {{week_top3}} here and is filled in when the message goes out. Discord’s formatting works, like **bold** and links. Only the role you pick can be pinged.'), err], footer: [go, remove], isDirty: () => dirty });
  }
  // The finished message, before anything is saved
  function confirmMessage(m, body, r) {
    const err = h('p', { class: 'crm-field-error', role: 'alert' });
    const go = button(m ? 'Save' : 'Schedule it', async () => {
      go.disabled = true; err.textContent = '';
      try { data = await request(m ? 'PATCH' : 'POST', `bot/messages${m ? `/${m.id}` : ''}`, body); closePanel({ force: true }); toast(m ? 'Saved' : 'Scheduled', { kind: 'ok', ms: 2500 }); draw(); } catch (e) { err.textContent = e.message; } finally { go.disabled = false; }
    }, { kind: 'primary' });
    const live = /\{\{/.test(body.text) || body.card;
    openPanel({
      label: 'Preview · nothing is saved or sent yet', title: body.name || 'New message',
      body: [
        r.problem ? h('p', { class: 'crm-note is-warn' }, `Right now this would be skipped: ${r.problem}. If that’s still so when it’s due, nothing is posted and the Bot tab says why.`) : null,
        asPost(r.message, r.role && roleName(r.role)), warning(blocked(body.channel, body.role)),
        h('p', { class: 'crm-note' }, `${whenText(body)} · ${channelName(body.channel)} · ${r.role ? `pings ${roleName(r.role)}` : 'pings nobody'}`),
        live ? h('p', { class: 'crm-note is-muted' }, 'This is the data as it is now. The message uses what’s there when it goes out.') : null, err,
      ],
      footer: [go, button('Keep editing', () => editMessage(m, { ...body, card: body.card || '', role: body.role || '', date: body.date || '' }))], isDirty: () => true,
    });
  }
  function messageRow(m) {
    const finished = m.on && !m.next_at;
    const flip = async (on) => {
      try { data = await request('PATCH', `bot/messages/${m.id}`, { on }); toast(`${m.name}: ${on ? 'on' : 'off'}`, { kind: 'ok', ms: 2500 }); } catch (err) { toastError(err); }
      draw();
    };
    const facts = [finished ? (m.last_at ? 'Sent' : 'Finished') : m.on ? `Next: ${fmtDateTime(m.next_at)}` : 'Off', m.last_at ? `Last sent ${fmtDateTime(m.last_at)}` : null].filter(Boolean).join(' · ');
    return h('li', { class: ['crm-bot-row', (!m.on || finished) && 'is-off'] }, toggle(m.on && !finished, m.name, flip),
      h('div', { class: 'crm-bot-main' }, h('h3', {}, m.name), h('p', { class: 'crm-note' }, `${whenText(m)} · ${channelName(m.channel)}${m.role ? ` · pings ${roleName(m.role)}` : ''}`),
        m.text ? h('p', { class: 'crm-bot-text' }, m.text) : null, m.card ? h('p', { class: 'crm-note' }, `Card: ${(data.cards.find((x) => x.id === m.card) || {}).label || 'one that’s gone'}`) : null, h('p', { class: 'crm-note is-muted' }, facts), m.on ? warning(blocked(m.channel, m.role)) : null, m.note ? h('p', { class: 'crm-note is-error' }, m.note) : null),
      button('Edit', () => editMessage(m), { kind: 'chip' }));
  }
  const messagesSection = () => h('section', { class: 'crm-section' },
    h('div', { class: 'crm-section-head' }, h('h2', { class: 'crm-section-title' }, 'Scheduled messages'), button('New message', () => editMessage(null), { kind: 'primary', disabled: !channels().length, title: channels().length ? null : 'Add the bot to a server first' })),
    data.messages.length ? h('ul', { class: 'crm-bot-list' }, data.messages.map(messageRow)) : h('p', { class: 'crm-note is-muted' }, 'Nothing scheduled. A message can go out once, every day or on the days you pick, with live data from the site in it.'));

  // --- online status ---
  function editLines() {
    const st = data.status;
    let dirty = false;
    const box = h('textarea', { rows: 20, lang: 'ja', 'aria-label': 'Lines, one per row', oninput: () => { dirty = true; } }, st.lines.join('\n'));
    const err = h('p', { class: 'crm-field-error', role: 'alert' });
    const put = async (btn, lines) => {
      btn.disabled = true; err.textContent = '';
      try { data = await request('PUT', 'bot/status', { lines }); closePanel({ force: true }); toast('Lines saved', { kind: 'ok', ms: 2500 }); draw(); } catch (e) { err.textContent = e.message; } finally { btn.disabled = false; }
    };
    const go = button('Save', () => put(go, box.value.split('\n')), { kind: 'primary' });
    const reset = st.own && button('Back to the built-in lines', () => { if (window.confirm('Replace your lines with the built-in ones?')) put(reset, []); });
    openPanel({ label: 'Online status', title: 'Lines, one per row', subtitle: 'Each one is shown for a day. New lines come up first, and one that was shown lately waits its turn, whatever you change here.', body: [h('div', { class: 'crm-field' }, box), err], footer: [go, reset], isDirty: () => dirty });
  }
  // Special dates: a switch, the date and its line; ones he added can be taken off again
  const MONTHS = Array.from({ length: 12 }, (_, i) => day(`2028-${String(i + 1).padStart(2, '0')}-01`, { month: 'long' }));
  const dateName = (when) => ({ jlpt: 'JLPT day (first Sunday of July and December)', 'jlpt-eve': 'The day before the JLPT' }[when] || day(`2028-${when}`, { month: 'long', day: 'numeric' }));
  function editDates() {
    let dirty = false;
    const touch = () => { dirty = true; };
    const rows = data.status.dates.map((x) => ({ ...x }));
    const listEl = h('ul', { class: 'crm-bot-list' }), err = h('p', { class: 'crm-field-error', role: 'alert' });
    const show = () => listEl.replaceChildren(...rows.map((x) => {
      const row = h('li', { class: ['crm-bot-row', !x.on && 'is-off'] },
        toggle(x.on, dateName(x.when), (on) => { x.on = on; row.classList.toggle('is-off', !on); touch(); }),
        h('div', { class: 'crm-bot-main' }, field(dateName(x.when), h('input', { type: 'text', lang: 'ja', value: x.text, oninput: (e) => { x.text = e.target.value; touch(); } }))),
        x.builtIn ? null : button('Remove', () => { rows.splice(rows.indexOf(x), 1); touch(); show(); }, { kind: 'chip' }));
      return row;
    }));
    const month = h('select', {}, MONTHS.map((m, i) => h('option', { value: String(i + 1).padStart(2, '0') }, m)));
    const date = h('input', { type: 'number', min: 1, max: 31, value: 1 });
    const text = h('input', { type: 'text', lang: 'ja' });
    const add = button('Add date', () => {
      const when = `${month.value}-${String(Number(date.value) || 0).padStart(2, '0')}`, d = new Date(`2028-${when}T12:00:00Z`);
      err.textContent = Number.isNaN(d.getTime()) || d.toISOString().slice(5, 10) !== when ? 'That date doesn’t exist.' : rows.some((x) => x.when === when) ? 'That date already has a line above.' : !text.value.trim() ? 'Type the line to show that day.' : '';
      if (err.textContent) return;
      rows.push({ when, text: text.value.trim(), on: true, builtIn: false }); text.value = ''; touch(); show();
    });
    const go = button('Save', async () => {
      go.disabled = true; err.textContent = '';
      try { data = await request('PUT', 'bot/status', { dates: rows.map(({ when, text: t, on }) => ({ when, text: t, on })) }); closePanel({ force: true }); toast('Special dates saved', { kind: 'ok', ms: 2500 }); draw(); } catch (e) { err.textContent = e.message; } finally { go.disabled = false; }
    }, { kind: 'primary' });
    show();
    openPanel({ label: 'Online status', title: 'Special dates', subtitle: 'On these days the bot shows this line in place of one from the list. Turn one off and that day gets an ordinary line.', body: [listEl, h('div', { class: 'crm-bot-controls' }, field('Month', month), field('Day', date), field('Line', text, true)), add, err], footer: [go], isDirty: () => dirty });
  }
  function statusSection() {
    const st = data.status, now = st.now, seen = now && Date.now() - Date.parse(now.at) < 15 * 60000;
    const state = !st.on ? 'Off. The bot shows as offline, and commands still work.' : !now ? 'Not running yet.' : now.state === 'online' && seen ? 'Online now.' : now.state === 'online' ? `Last seen online ${fmtDateTime(now.at)}.` : 'Offline just now. It keeps trying to reconnect.';
    return h('section', { class: 'crm-section' }, h('h2', { class: 'crm-section-title' }, 'Online status'),
      h('ul', { class: 'crm-bot-list' }, h('li', { class: ['crm-bot-row', !st.on && 'is-off'] },
        toggle(st.on, 'Show as online', (on) => save('status', { on }, on ? 'It comes online within 5 minutes' : 'It goes offline within 5 minutes')),
        h('div', { class: 'crm-bot-main' }, h('h3', {}, 'Show as online, with a new line each day'), h('p', { class: 'crm-bot-text', lang: 'ja' }, st.today), h('p', { class: 'crm-note is-muted' }, `Today’s line, from ${st.own ? 'your own' : 'the built-in'} ${st.lines.length}. ${state}`),
          h('p', { class: 'crm-note is-muted' }, `Each day it picks at random from the lines that have waited longest, so ${st.lines.length === 1 ? 'with one line, it’s the same every day' : `the same one takes at least ${st.soonest} days to come back`}.`),
          h('div', { class: 'crm-bot-controls' }, button('Edit lines', editLines, { kind: 'chip' }), button('Special dates', editDates, { kind: 'chip' }))))),
      h('h3', { class: 'crm-bot-next-title' }, 'The next 14 days'),
      h('ol', { class: 'crm-mini-list crm-bot-next' }, st.next.map((x) => h('li', {}, h('span', { class: 'crm-muted' }, day(x.day)), h('span', { lang: 'ja' }, x.text), x.special ? h('span', { class: 'crm-muted' }, 'special date') : null))));
  }

  // --- the top: who posts ---
  function goLive(btn) {
    if (!window.confirm('Go live? From the next one on, the bot sends the daily posts and scheduled messages, each in the channel you picked.\n\nTurn off Sapphire’s daily crossword message too, or people will hear about it twice.')) return;
    btn.disabled = true;
    save('settings', { live: true }, 'The bot is live');
  }
  function top() {
    const live = data.settings.live;
    const flip = live ? button('Back to test mode', () => { flip.disabled = true; save('settings', { live: false }, 'Test mode: the bot posts nothing'); })
      : button('Go live', () => goLive(flip), { kind: 'primary', disabled: !channels().length || !data.connected });
    const notes = [
      !data.connected && ['bad', 'The bot isn’t connected: its token is missing.'],
      data.connected && !data.servers.length && !data.problem && ['warn', 'The bot isn’t in a server yet, so there are no channels to pick. Everything else can be looked at.'],
      data.problem && ['bad', data.problem],
      data.error && Date.now() - Date.parse(data.error.at) < 7 * 86400000 && ['warn', `Last problem: ${data.error.text}, ${fmtDateTime(data.error.at)}`],
    ].filter(Boolean);
    return h('section', { class: ['crm-bot-top', live && 'is-live'] },
      h('div', {}, h('p', { class: 'crm-bot-state' }, live ? 'Live' : 'Test mode'),
        h('p', { class: 'crm-note' }, live ? `The bot sends everything that’s switched on below${data.servers.length ? `, in ${list(data.servers.map((x) => x.name))}` : ''}.` : 'The bot posts nothing. Set things up below, preview them, then go live. Until then the results post keeps going out the old way.')),
      flip, notes.length ? h('ul', { class: 'crm-checks' }, notes.map(([k, t]) => h('li', { class: `is-${k}` }, t))) : null);
  }

  function draw() {
    if (!root.isConnected) return;
    root.replaceChildren(
      h('div', { class: 'crm-view-head' }, h('h1', { class: 'crm-view-title' }, 'Bot', h('span', { class: 'crm-view-ja', lang: 'ja' }, 'まだまだたん'))),
      ...(data ? [top(), dailySection(), messagesSection(), statusSection(),
        data.posts.length ? h('section', { class: 'crm-section' }, h('h2', { class: 'crm-section-title' }, 'Recent daily posts'),
          h('ul', { class: 'crm-mini-list crm-bot-posts' }, data.posts.map((p) => h('li', {}, `${POSTED[p.kind]} for ${day(p.day)}`, h('span', { class: 'crm-muted' }, p.skipped ? ` · ${skipText(p.skipped)}` : ` · sent ${fmtDateTime(p.posted_at)}`))))) : null,
        h('p', { class: 'crm-note is-muted' }, 'Times are Chicago time, in steps of 5 minutes.')].filter(Boolean)
        : [h('p', { class: 'crm-note is-muted' }, 'Loading…')]));
  }
  draw();
  request('GET', 'bot').then((d) => { data = d; draw(); }, (err) => { if (root.isConnected) root.append(h('p', { class: 'crm-note is-error' }, err.message)); });
  return () => {};                                   // its data isn't the desk's own, so a sync has nothing new to draw
}
