// Display text hygiene shared by ingest scripts and server/UI renderers.
// Strips decorative emojis that merchants inject into feed titles and promo
// headlines (e.g. "🔥AutoFull M6 Ultra+", "🎁12% Rabatt🎁") while preserving
// European letters, numbers, currency symbols, units, and trademark marks.
'use strict';

// Extended_Pictographic covers standard emoji blocks (excluding ©, ®, ™ legal marks);
// Regional Indicators cover flag sequences; variation selectors and ZWJs are cleaned alongside them.
const EMOJI_RE =
  /(?![©®™])(?:\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]|[\u{1F3FB}-\u{1F3FF}]|\u200D|\uFE0E|\uFE0F)/gu;

/** Remove emoji pictographs and collapse whitespace without altering real copy. */
function cleanDisplayText(raw) {
  if (raw == null) return '';
  return String(raw)
    .replace(EMOJI_RE, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—:|•·!]+(?=\S)/, (m) => (m.includes('-') || m.includes('–') ? m : ''))
    .trim();
}

module.exports = { cleanDisplayText, EMOJI_RE };
