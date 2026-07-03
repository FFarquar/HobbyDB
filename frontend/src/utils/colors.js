// Fallback colors for lookups (Scale/Period/Nationality) that don't have an
// admin-chosen `color` yet. Colors are assigned per-list using the golden
// angle (137.508°) so uncolored siblings are always spread evenly around the
// hue wheel — a plain hash-per-id can put several items in the same list by
// pure chance (birthday-paradox clustering), which reads as "all the same".

const GOLDEN_ANGLE = 137.508;

function hslToHex(h, s, l) {
  s /= 100;
  l /= 100;
  const k = n => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const toHex = n => Math.round(255 * f(n)).toString(16).padStart(2, '0');
  return `#${toHex(0)}${toHex(8)}${toHex(4)}`;
}

// Returns { [lookupId]: hexColor } for a full list of same-type lookups —
// admin-set colors pass through untouched; unset ones are spaced evenly
// among themselves so they never collide within this list.
export function buildLookupColorMap(lookups) {
  const map = {};
  let autoIndex = 0;
  for (const lookup of lookups || []) {
    if (lookup.color) {
      map[lookup.id] = lookup.color;
    } else {
      const hue = (autoIndex * GOLDEN_ANGLE) % 360;
      map[lookup.id] = hslToHex(hue, 55, 45);
      autoIndex++;
    }
  }
  return map;
}

export function getContrastText(hex) {
  if (!hex) return '#fff';
  const clean = hex.replace('#', '');
  const r = parseInt(clean.substring(0, 2), 16) / 255;
  const g = parseInt(clean.substring(2, 4), 16) / 255;
  const b = parseInt(clean.substring(4, 6), 16) / 255;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.55 ? '#000' : '#fff';
}
