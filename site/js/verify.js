// verify.html: Cloudflare's check has been passed (the page only loads after it), so back to the
// site after a moment. Nothing else: no service worker, no data (README 離線).
setTimeout(() => location.replace('./'), 1500);
