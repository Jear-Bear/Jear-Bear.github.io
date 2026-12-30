// waitlist.js — the old Crossword+ waitlist. Crossword+ is open, so nobody can join, and the emails
// were deleted once everyone had the one email they asked for. The link at the bottom of that email
// still has to answer kindly, so it stays (table crossword_waitlist, empty).
//
//   GET  /public/crossword-leave?t=…  the link in that email

const page = (title, msg) => new Response(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title>
<style>body{font:16px/1.6 system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 20px;color:#222;background:#f7f4ec}a{color:#2a62b0}</style></head>
<body><h1 style="font-size:1.4rem">${title}</h1><p>${msg}</p><p><a href="https://www.jareddesu.com/tools/crossword/">Back to the crossword</a></p></body></html>`,
{ status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });

export async function leaveWaitlist(env, url) {
  const t = (url.searchParams.get('t') || '').replace(/[^0-9a-f]/g, '').slice(0, 32);
  if (t.length === 32) await env.DB.prepare('DELETE FROM crossword_waitlist WHERE token = ?').bind(t).run();
  // Same answer whether or not the link matched, so it can't be used to probe
  return page('You’re off the list', 'Your email isn’t on the Crossword+ list any more, and nothing else will be sent. The daily crosswords are still free, so come back anytime.');
}
