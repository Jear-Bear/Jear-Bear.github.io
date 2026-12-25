// home.js — the homepage's videos, and picking up the guide where you left off.

// Videos: the newest long-form upload goes first. The daily stats job
// (scripts/sponsor-stats.mjs) records it in stats.public.json.
(function () {
    var list = document.getElementById('vids');
    function when(iso) {
        var d = new Date(iso);
        if (isNaN(d)) return '';
        return ' · ' + d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/Chicago' });
    }
    function esc(t) { var d = document.createElement('div'); d.textContent = t; return d.innerHTML.replace(/"/g, '&quot;'); }
    function play(li) {
        var id = li.getAttribute('data-id');
        var f = document.createElement('iframe');
        f.src = 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&rel=0';
        f.title = li.querySelector('.vid-title').textContent;
        f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
        f.allowFullscreen = true;
        li.querySelector('.vid-play').replaceWith(f);
    }
    list.addEventListener('click', function (e) {
        var b = e.target.closest('.vid-play');
        if (b) play(b.closest('.vid'));
    });
    fetch('data/sponsorships/stats.public.json', { cache: 'no-cache' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
            var v = d && d.latestVideo;
            if (!v || !/^[\w-]{11}$/.test(v.id)) return;
            var current = list.querySelector('.is-latest');
            if (current && current.getAttribute('data-id') === v.id) return;
            if (current) current.remove();
            var dupe = list.querySelector('[data-id="' + v.id + '"]');
            if (dupe) dupe.remove();
            var li = document.createElement('li');
            li.className = 'vid is-latest';
            li.setAttribute('data-id', v.id);
            li.innerHTML =
                '<button class="vid-play" type="button" aria-label="Play: ' + esc(v.title) + '">' +
                '<img src="https://i.ytimg.com/vi/' + v.id + '/hqdefault.jpg" alt="" width="480" height="360">' +
                '<span class="vid-btn" aria-hidden="true"></span></button>' +
                '<a class="vid-title" href="https://www.youtube.com/watch?v=' + v.id + '" target="_blank" rel="noopener">' + esc(v.title) + '</a>' +
                '<p class="vid-note">Latest video' + when(v.publishedAt) + '</p>';
            list.insertBefore(li, list.firstChild);
        })
        .catch(function () {});
})();

// The guide saves which chapters are read in this browser: mark those spines,
// and point the main button at the next chapter. This only reads, never writes.
(function () {
  var s;
  try { s = JSON.parse(localStorage.getItem('jareddesu.guide.v1') || 'null'); } catch (e) { return; }
  if (!s || !s.done) return;
  var spines = [].slice.call(document.querySelectorAll('.shelf li'));
  var next = null, read = 0;
  spines.forEach(function (li) {
    if (s.done[li.dataset.slug]) { li.classList.add('is-read'); read++; } else if (!next) next = li;
  });
  var cta = document.querySelector('[data-guide-cta]');
  if (!read || !next || !cta) return;
  cta.href = next.querySelector('a').getAttribute('href');
  cta.textContent = 'Continue the guide: chapter ' + (spines.indexOf(next) + 1);
})();
