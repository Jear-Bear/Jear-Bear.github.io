// studio-look.js: the mouse and the view in first person. A captured mouse can report a single huge jump out of nowhere, a burst
// of old movement after a slow picture, or whatever it did before it was captured. This takes the movement in as it
// comes and hands it out per picture, so the view turns as far as the hand moved and never jumps.
const KEY = 'crm.3d.mouse'; const STEP = 0.0009;                          // how far one count turns the view, at the middle of the slider
let speed = (() => { try { const x = Number(localStorage.getItem(KEY)); return x >= 0.2 && x <= 4 ? x : 1; } catch { return 1; } })();
export const mouseSpeed = () => speed;
export function setMouseSpeed(x) { speed = Math.max(0.2, Math.min(4, x)); try { localStorage.setItem(KEY, String(speed)); } catch { /* storage blocked */ } }

// How much of the room he sees at once in first person, across the picture, in degrees
const WIDE = 'crm.3d.fov'; let fov = (() => { try { const x = Number(localStorage.getItem(WIDE)); return x >= 60 && x <= 120 ? x : 96; } catch { return 96; } })();
export const viewWidth = () => fov;
export function setViewWidth(x) { fov = Math.max(60, Math.min(120, x)); try { localStorage.setItem(WIDE, String(fov)); } catch { /* storage blocked */ } }

export function steady() {
  let x = 0; let y = 0; let usual = 4; let odd = null; let from = 0;
  return {
    // Captured at t: what's reported in the first moment is how it got there, not a look around
    start(t) { x = 0; y = 0; usual = 4; odd = null; from = t + 100; },
    move(dx, dy, t) {
      if (t < from || !(Number.isFinite(dx) && Number.isFinite(dy))) return; const size = Math.hypot(dx, dy);
      if (size > 45 && size > usual * 6) {                                // out of nowhere: only believed when the next one says the same
        if (odd && t - odd.t < 60 && size < odd.size * 3 && odd.size < size * 3 && dx * odd.dx + dy * odd.dy > 0.6 * size * odd.size) { x += dx + odd.dx; y += dy + odd.dy; usual = size / 2; odd = null; } else odd = { dx, dy, size, t };
        return;
      }
      odd = null; usual = Math.max(3, usual * 0.8 + size * 0.2); x += dx; y += dy;
    },
    // How far to turn in this picture (radians: right, down)
    take(dt) {
      const s = Math.min(dt, 0.034); const k = STEP * speed; const most = (7 * s) / k; const share = 1 - Math.exp(-s * 40); const size = Math.hypot(x, y); if (size < 0.05) { x = 0; y = 0; return null; }
      const want = Math.min(size * share, most) / size; const out = [x * want * k, y * want * k]; x -= x * want; y -= y * want;
      const left = Math.hypot(x, y); if (left > most * 3) { x *= (most * 3) / left; y *= (most * 3) / left; } return out;      // after a slow picture the rest is let go
    },
  };
}
