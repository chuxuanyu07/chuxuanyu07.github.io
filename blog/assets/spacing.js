'use strict';

// Source offsets let the build and the search dialog use identical boundaries.
// Replace horizontal whitespace only at a boundary; line breaks end the run.
function mixedSpacing(replace) {
  let left, spaces = [], opening;
  function reset() {
    left = opening = undefined;
    spaces = [];
  }
  function token(type, start) {
    const gap = left && type && left !== type && left !== 'punct' && type !== 'punct';
    if (gap || (left && (left === 'punct' || type === 'punct'))) {
      for (const [a,b] of spaces) replace(a,b,false);
      if (gap) replace(opening ?? start,opening ?? start,true);
    }
    reset();
    left = type;
  }
  function text(value, offset=0) {
    const chunks = /[ \t\u00a0\u2000-\u200a\u202f\u3000]+|&(?:#\d+|#x[\da-f]+|[a-z]+);|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+|[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{M}\p{Nd}]+|./gsiu;
    for (const m of value.matchAll(chunks)) {
      const part=m[0], start=offset+m.index;
      if (/^[ \t\u00a0\u2000-\u200a\u202f\u3000]|^&(?:nbsp|ensp|emsp|thinsp|#160|#xa0);$/i.test(part)) {
        spaces.push([start,start+part.length]);
      } else if (/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(part)) {
        token('east',start);
      } else if (/^[\p{L}\p{M}\p{Nd}]/u.test(part)) {
        token('west',start);
      } else if (/^[，。、：；？！《》「」『』（）【】…]/u.test(part)) {
        token('punct',start);
      } else {
        reset();
      }
    }
  }
  return {text, token, reset, open(start){opening ??= start}};
}

if (typeof module !== 'undefined') module.exports = mixedSpacing;
