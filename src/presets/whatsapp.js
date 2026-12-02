// Built-in tweaks for WhatsApp Web, ported from the Ferdium recipe (webview.js + webview-unsafe.js).
// Ferdium's own API (setBadge, loop, injectCSS ...) is not needed here: AIO reads the unread count from the page
// title, injects the CSS files itself and tells the page about the theme through window.__AIO / the 'aio-theme' event.
(function () {
  // 1. Dark mode: WhatsApp switches its own dark palette on the 'dark' class of <body> (the recipe's handleDarkMode).
  var apply = function (dark) { if (document.body) document.body.classList.toggle('dark', !!dark); };
  apply(window.__AIO && window.__AIO.dark);
  window.addEventListener('aio-theme', function (e) { apply(e.detail && e.detail.dark); });
  if (!document.body) document.addEventListener('DOMContentLoaded', function () { apply(window.__AIO && window.__AIO.dark); });

  // 2. History throttle: WhatsApp can hammer history.pushState, which Chromium rate-limits and then logs/freezes
  //    ("Throttling navigation"). Allow one call per 5 s, as the recipe does.
  if (!window.__aioPushState) {
    window.__aioPushState = window.history.pushState;
    var count = 0;
    window.history.pushState = function () {
      if (count < 1) {
        window.__aioPushState.apply(window.history, arguments);
        count++;
        if (count === 1) setTimeout(function () { count = 0; }, 5000);
      }
    };
  }
})();
