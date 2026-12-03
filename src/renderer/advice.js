'use strict';
// When to /clear or move to a new chat, from the context fill and the prompt cache.
// Context fill sets the level. A cold cache with a sizeable context means the next message
// re-writes the whole context at full price, so starting clean is cheaper.

const Advice = (() => {
  // In the window translate is a global (i18n.js); under node (the tests) it comes from the module.
  const translate = typeof module !== 'undefined' ? require('../shared/i18n').translate : globalThis.translate;

  // Built on each call so the texts follow the current language.
  function levels() {
    return {
      fresh: { emoji: '🟢', label: '', tip: translate('Temiz, devam.') },
      ok: { emoji: '🟡', label: '', tip: translate('Sorun yok, göz kulak ol.') },
      cold: { emoji: '♻️', label: '/clear', tip: translate('Cache soğudu: bir sonraki mesaj bütün context\'i tam fiyattan yeniden yazar. İş bittiyse /clear daha ucuz.') },
      clear: { emoji: '🟠', label: '/clear', tip: translate('Context doluyor: işi toparla, sonra /clear.') },
      new: { emoji: '🔴', label: translate('yeni chat'), tip: translate('Context neredeyse dolu: yeni chat aç.') },
    };
  }

  // cache: { seen, warm, expiresAt (unix seconds) } from Claude Code's prompt_cache, or null.
  function advise(ctx, cache, now = Date.now()) {
    if (typeof ctx !== 'number') return null;
    let cold = false;
    let cacheLeftMin = null;
    if (cache && cache.seen) {
      if (typeof cache.expiresAt === 'number') {
        const left = cache.expiresAt * 1000 - now;
        cold = left <= 0;
        if (!cold) cacheLeftMin = Math.floor(left / 60000);
      } else {
        cold = cache.warm === false;
      }
    }
    let level;
    if (ctx >= 80) level = 'new';
    else if (ctx >= 60) level = 'clear';
    else if (cold && ctx >= 30) level = 'cold';
    else if (ctx >= 40) level = 'ok';
    else level = 'fresh';
    return { level, cold, cacheLeftMin, ...levels()[level] };
  }

  return { advise, levels };
})();

if (typeof module !== 'undefined') module.exports = Advice;
