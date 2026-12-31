// The page's language (README 語言), picked before anything is drawn: a classic script in <head>,
// so <html lang> is set before the body is parsed and the CSS shows the right copy of the
// page's own text (index.html carries both, data-l="zh" / data-l="th"). Order: ?lang=th|zh
// (remembered), the language picked before (localStorage trip2077.lang), Thai when the browser's
// first language is Thai, otherwise Traditional Chinese. site/js/i18n.js does the rest.
(function () {
  var KEY = 'trip2077.lang';
  var pick = '';
  try {
    var q = new URLSearchParams(location.search).get('lang');
    if (q === 'th' || q === 'zh') {
      pick = q;
      localStorage.setItem(KEY, q);
    }
  } catch { /* blocked storage: this visit only */ }
  if (!pick) {
    try {
      var saved = localStorage.getItem(KEY);
      if (saved === 'th' || saved === 'zh') pick = saved;
    } catch { /* blocked storage */ }
  }
  if (!pick) {
    var first = (navigator.languages && navigator.languages[0]) || navigator.language || '';
    pick = /^th(?:-|$)/i.test(first) ? 'th' : 'zh';
  }
  if (pick === 'th') {
    document.documentElement.lang = 'th';
    document.title = 'TRIP2077 // ภารกิจไนต์ซิตี้กรุงเทพฯ';
  }
}());
