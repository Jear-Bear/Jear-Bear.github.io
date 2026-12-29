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
  const channels = () => (data.server ? data.server.channels : []);
  const channelName = (id) => { const c = channels().find((x) => x.id === id); return c ? `#${c.name}` : 'a channel that’s gone'; };
  const roleName = (id) => { const r = (data.server ? data.server.roles : []).find((x) => x.id === id); return r ? `@${r.name}` : 'a role that’s gone'; };
  function channelSelect(value, { empty, label, ...more }) {
    const el = h('select', { 'aria-label': label, disabled: !data.server, ...more }, h('option', { value: '' }, data.server ? empty : 'Not in a server yet'));
    const groups = new Map();
    for (const c of channels()) { if (!groups.has(c.group)) groups.set(c.group, []); groups.get(c.group).push(h('option', { value: c.id }, `#${c.name}`)); }
    groups.forEach((options, g) => el.append(...(g ? [h('optgroup', { label: g }, options)] : options)));
    if (value && !channels().some((c) => c.id === value)) el.append(h('option', { value }, 'A channel that’s gone'));
    el.value = value || '';
    return el;
  }
  function roleSelect(value, more) {
    const roles = data.server ? data.server.roles : [];
    const el = h('select', { disabled: !data.server, ...more }, h('option', { value: '' }, 'Nobody'), roles.map((r) => h('option', { value: r.id }, `@${r.name}`)));
    if (value && !roles.some((r) => r.id === value)) el.append(h('option', { value }, 'A role that’s gone'));
    el.value = value || '';
    return el;
  }
  const timeInput = (value, label, more) => h('input', { type: 'time', step: 300, value, 'aria-label': label, ...more });
  const field = (label, control, wide) => h('label', { class: ['crm-field', wide && 'is-wide'] }, h('span', { class: 'crm-field-name' }, label), control);

  // --- a post, as Discord would show it, near enough (**bold** and line breaks) ---
  const rich = (text) => String(text || '').split('\n').flatMap((line, i) => [i ? h('br') : null, line.split(/(\*\*[^*]+\*\*)/).map((s) => (/^\*\*.+\*\*$/.test(s) ? h('strong', {}, s.slice(2, -2)) : s.replace(/\\([\\*_~`|>#-])/g, '$1').replace(/(^|\s)\*([^*\n]+)\*/g, '$1$2')))]);
  const asPost = (m) => h('div', { class: 'crm-bot-post' }, h('p', {}, rich(m.content)),
    (m.embeds || []).map((e) => h('div', { class: 'crm-bot-embed' }, e.title ? h('p', {}, h('strong', {}, e.title)) : null, e.description ? h('p', {}, rich(e.description)) : null,
      (e.fields || []).map((f) => h('p', {}, h('strong', {}, rich(f.name)), h('br'), rich(f.value))))),
    (m.components || []).flatMap((r) => r.components).length ? h('p', { class: 'crm-bot-buttons' }, m.components.flatMap((r) => r.components).map((b) => h('span', {}, b.label))) : null);
  async function preview(post, title, btn) {
    const r = await busy(btn, () => request('GET', `bot/preview?post=${post}`)).catch(() => null);
    if (!r) return;
    openPanel({ label: 'Preview · nothing is sent', title, body: r.message ? [asPost(r.message), r.picture ? h('p', { class: 'crm-note is-muted' }, 'The results picture is added after it’s posted.') : null] : h('p', { class: 'crm-note' }, r.none) });
  }

  // --- the daily posts ---
  function dailyPost({ title, what, on, key, controls, post }) {
    const see = button('Preview', () => preview(post, title, see), { kind: 'chip' });
    return h('li', { class: ['crm-bot-row', !on && 'is-off'] },
      toggle(on, title, (v) => save('settings', { [key]: v }, `${title}: ${v ? 'on' : 'off'}`)),
      h('div', { class: 'crm-bot-main' }, h('h3', {}, title), h('p', { class: 'crm-note is-muted' }, what), h('div', { class: 'crm-bot-controls' }, controls)), see);
  }
  function dailySection() {
    const s = data.settings;
    const pick = (key, label, empty, said) => channelSelect(s[key], { label, empty, onchange: (e) => save('settings', { [key]: e.target.value || null }, said) });
    const at = (key, label) => timeInput(s[key], label, { onchange: (e) => { if (e.target.value) save('settings', { [key]: e.target.value }, 'Time saved'); } });
    const ping = roleSelect(s.role, { 'aria-label': 'Role to ping', onchange: (e) => save('settings', { role: e.target.value || null }, 'Ping saved') });
    return h('section', { class: 'crm-section' }, h('h2', { class: 'crm-section-title' }, 'Daily posts'),
      h('ul', { class: 'crm-bot-list' },
        dailyPost({ title: 'Today’s crossword', what: 'The day’s theme, a warm-up clue and buttons to play.', on: s.crosswordOn, key: 'crosswordOn', post: 'crossword',
          controls: [field('Channel', pick('crosswordChannel', 'Channel for today’s crossword', s.channel ? 'Same as the results' : 'Pick a channel', 'Channel saved')), field('Time', at('crosswordAt', 'Time for today’s crossword')), field('Ping', ping)] }),
        dailyPost({ title: 'Crossword results', what: 'Yesterday’s results and streaks. Last week’s points on Mondays, season winners on the 1st.', on: s.resultsOn, key: 'resultsOn', post: 'results',
          controls: [field('Channel', pick('channel', 'Channel for the results', 'Pick a channel', 'Channel saved')), field('Time', at('resultsAt', 'Time for the results'))] }),
        dailyPost({ title: 'Kana Wordle results', what: 'Goes out at the same time as the crossword results.', on: s.wordleOn, key: 'wordleOn', post: 'wordle',
          controls: [field('Channel', pick('wordleChannel', 'Channel for the Kana Wordle results', 'In the crossword results post', 'Channel saved'))] })));
  }

  // --- scheduled messages ---
  function editMessage(m) {
    const f = m || { name: '', text: '', channel: '', role: '', repeat: 'weekly', days: '', date: '', time: '18:00', on: true };
    let dirty = false;
    const name = h('input', { value: f.name, maxlength: 60, placeholder: 'Only you see this' });
    const text = h('textarea', { rows: 7, maxlength: 2000 }, f.text);
    const channel = channelSelect(f.channel, { label: 'Channel', empty: 'Pick a channel' });
    const role = roleSelect(f.role, {});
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
    const go = button(m ? 'Save' : 'Schedule it', async () => {
      go.disabled = true; err.textContent = '';
      const body = { name: name.value, text: text.value, channel: channel.value, role: role.value || null, repeat: repeat.value, days: days.map((d) => d.querySelector('input')).filter((i) => i.checked).map((i) => i.value).join(''), date: date.value || null, time: time.value, on: m ? m.on : true };
      try { data = await request(m ? 'PATCH' : 'POST', `bot/messages${m ? `/${m.id}` : ''}`, body); dirty = false; closePanel({ force: true }); toast(m ? 'Saved' : 'Scheduled', { kind: 'ok', ms: 2500 }); draw(); } catch (e) { err.textContent = e.message; } finally { go.disabled = false; }
    }, { kind: 'primary' });
    const remove = m && button('Delete', async () => {
      if (!window.confirm(`Delete “${m.name}”? This can’t be undone.`)) return;
      data = await busy(remove, () => request('DELETE', `bot/messages/${m.id}`)); closePanel({ force: true }); toast('Deleted'); draw();
    });
    const body = h('div', { class: 'crm-form-grid', oninput: () => { dirty = true; } },
      field('Message', text, true), field('Name', name, true), field('Channel', channel), field('Ping', role), field('How often', repeat), field('Time (Chicago)', time), dateField, daysField);
    openPanel({ label: 'Scheduled message', title: m ? m.name : 'New message', body: [body, h('p', { class: 'crm-note is-muted' }, 'Discord’s formatting works, like **bold** and links. Only the role you pick can be pinged.'), err], footer: [go, remove], isDirty: () => dirty });
  }
  function messageRow(m) {
    const finished = m.on && !m.next_at;
    const flip = async (on) => {
      try { data = await request('PATCH', `bot/messages/${m.id}`, { on }); toast(`${m.name}: ${on ? 'on' : 'off'}`, { kind: 'ok', ms: 2500 }); } catch (err) { toastError(err); }
      draw();
    };
    const facts = [finished ? (m.last_at ? 'Sent' : 'Finished') : m.on ? `Next: ${fmtDateTime(m.next_at)}` : 'Off', m.last_at ? `Last sent ${fmtDateTime(m.last_at)}` : null].filter(Boolean).join(' · ');
    return h('li', { class: ['crm-bot-row', (!m.on || finished) && 'is-off'] }, toggle(m.on && !finished, m.name, flip),
      h('div', { class: 'crm-bot-main' }, h('h3', {}, m.name), h('p', { class: 'crm-note' }, `${whenText(m)} · ${data.server ? channelName(m.channel) : 'not in a server'}${m.role ? ` · pings ${roleName(m.role)}` : ''}`),
        h('p', { class: 'crm-bot-text' }, m.text), h('p', { class: 'crm-note is-muted' }, facts), m.note ? h('p', { class: 'crm-note is-error' }, m.note) : null),
      button('Edit', () => editMessage(m), { kind: 'chip' }));
  }
  const messagesSection = () => h('section', { class: 'crm-section' },
    h('div', { class: 'crm-section-head' }, h('h2', { class: 'crm-section-title' }, 'Scheduled messages'), button('New message', () => editMessage(null), { kind: 'primary', disabled: !data.server, title: data.server ? null : 'Add the bot to your server first' })),
    data.messages.length ? h('ul', { class: 'crm-bot-list' }, data.messages.map(messageRow)) : h('p', { class: 'crm-note is-muted' }, 'Nothing scheduled. A message can go out once, every day or on the days you pick.'));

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
    openPanel({ label: 'Online status', title: 'Lines, one per row', subtitle: 'Each one is shown for a day, and all of them come up before any repeats.', body: [h('div', { class: 'crm-field' }, box), st.own ? null : h('p', { class: 'crm-note is-muted' }, 'With your own list, the special dates (New Year, the JLPT and so on) are left out.'), err], footer: [go, reset], isDirty: () => dirty });
  }
  function statusSection() {
    const st = data.status, now = st.now, seen = now && Date.now() - Date.parse(now.at) < 15 * 60000;
    const state = !st.on ? 'Off. The bot shows as offline, and commands still work.' : !now ? 'Not running yet.' : now.state === 'online' && seen ? 'Online now.' : now.state === 'online' ? `Last seen online ${fmtDateTime(now.at)}.` : 'Offline just now. It keeps trying to reconnect.';
    return h('section', { class: 'crm-section' }, h('h2', { class: 'crm-section-title' }, 'Online status'),
      h('ul', { class: 'crm-bot-list' }, h('li', { class: ['crm-bot-row', !st.on && 'is-off'] },
        toggle(st.on, 'Show as online', (on) => save('status', { on }, on ? 'It comes online within 5 minutes' : 'It goes offline within 5 minutes')),
        h('div', { class: 'crm-bot-main' }, h('h3', {}, 'Show as online, with a new line each day'), h('p', { class: 'crm-bot-text', lang: 'ja' }, st.today), h('p', { class: 'crm-note is-muted' }, `Today’s line, from ${st.own ? 'your own' : 'the built-in'} ${st.lines.length}. ${state}`)),
        button('Edit lines', editLines, { kind: 'chip' }))));
  }

  // --- the top: who posts ---
  function goLive(btn) {
    if (!window.confirm('Go live? From the next one on, the bot sends the daily posts and scheduled messages in your server.\n\nTurn off Sapphire’s daily crossword message too, or people will hear about it twice.')) return;
    btn.disabled = true;
    save('settings', { live: true }, 'The bot is live');
  }
  function top() {
    const live = data.settings.live;
    const flip = live ? button('Back to test mode', () => { flip.disabled = true; save('settings', { live: false }, 'Test mode: the bot posts nothing'); })
      : button('Go live', () => goLive(flip), { kind: 'primary', disabled: !data.server || !data.connected });
    const notes = [
      !data.connected && ['bad', 'The bot isn’t connected: its token is missing.'],
      data.connected && !data.server && ['warn', 'The bot isn’t in a server yet, so there are no channels to pick. Everything else can be looked at.'],
      data.server && data.server.problem && ['bad', data.server.problem],
      data.error && Date.now() - Date.parse(data.error.at) < 7 * 86400000 && ['warn', `Last problem: ${data.error.text}, ${fmtDateTime(data.error.at)}`],
    ].filter(Boolean);
    return h('section', { class: ['crm-bot-top', live && 'is-live'] },
      h('div', {}, h('p', { class: 'crm-bot-state' }, live ? 'Live' : 'Test mode'),
        h('p', { class: 'crm-note' }, live ? `The bot sends everything that’s switched on below${data.server && data.server.name ? `, in ${data.server.name}` : ''}.` : 'The bot posts nothing. Set things up below, preview them, then go live. Until then the results post keeps going out the old way.')),
      flip, notes.length ? h('ul', { class: 'crm-checks' }, notes.map(([k, t]) => h('li', { class: `is-${k}` }, t))) : null);
  }

  function draw() {
    if (!root.isConnected) return;
    root.replaceChildren(
      h('div', { class: 'crm-view-head' }, h('h1', { class: 'crm-view-title' }, 'Bot', h('span', { class: 'crm-view-ja', lang: 'ja' }, 'まだまだたん'))),
      ...(data ? [top(), dailySection(), messagesSection(), statusSection(),
        data.posts.length ? h('section', { class: 'crm-section' }, h('h2', { class: 'crm-section-title' }, 'Recent daily posts'),
          h('ul', { class: 'crm-mini-list crm-bot-posts' }, data.posts.map((p) => h('li', {}, `${POSTED[p.kind]} for ${day(p.day)}`, h('span', { class: 'crm-muted' }, ` · sent ${fmtDateTime(p.posted_at)}`))))) : null,
        h('p', { class: 'crm-note is-muted' }, 'Times are Chicago time, in steps of 5 minutes.')].filter(Boolean)
        : [h('p', { class: 'crm-note is-muted' }, 'Loading…')]));
  }
  draw();
  request('GET', 'bot').then((d) => { data = d; draw(); }, (err) => { if (root.isConnected) root.append(h('p', { class: 'crm-note is-error' }, err.message)); });
  return () => {};                                   // its data isn't the desk's own, so a sync has nothing new to draw
}
