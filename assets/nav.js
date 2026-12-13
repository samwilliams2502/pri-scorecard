/* Header dropdown ("Weekly series"). Opens on click or tap, closes on
   Esc, outside click or when focus leaves it. Same file on
   samuelcwilliams.co.uk and pri.samuelcwilliams.co.uk. */
(function () {
  document.querySelectorAll(".nav-toggle").forEach(function (btn) {
    var item = btn.parentElement;
    var menu = document.getElementById(btn.getAttribute("aria-controls"));
    if (!menu) return;
    function set(open) {
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      menu.hidden = !open;
      item.classList.toggle("open", open);
    }
    btn.addEventListener("click", function () {
      set(btn.getAttribute("aria-expanded") !== "true");
    });
    document.addEventListener("click", function (e) {
      if (!item.contains(e.target)) set(false);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && btn.getAttribute("aria-expanded") === "true") {
        set(false);
        btn.focus();
      }
    });
    item.addEventListener("focusout", function (e) {
      if (e.relatedTarget && !item.contains(e.relatedTarget)) set(false);
    });
  });
})();

/* Dark mode switch. The page starts in the visitor's system setting (a small
   script in each page's <head> sets data-theme before the page draws). A click
   saves the choice in a cookie shared by samuelcwilliams.co.uk and
   pri.samuelcwilliams.co.uk, so it carries across both sites for a year. */
(function () {
  var root = document.documentElement;
  var buttons = document.querySelectorAll(".theme-toggle");
  function saved() {
    var m = document.cookie.match(/(?:^|; )theme=(dark|light)/);
    return m ? m[1] : null;
  }
  function apply(theme) {
    root.setAttribute("data-theme", theme);
    buttons.forEach(function (b) {
      b.setAttribute("aria-pressed", theme === "dark" ? "true" : "false");
    });
  }
  function save(theme) {
    var domain = /(^|\.)samuelcwilliams\.co\.uk$/.test(location.hostname) ? "; domain=samuelcwilliams.co.uk" : "";
    var secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = "theme=" + theme + "; path=/; max-age=31536000; SameSite=Lax" + domain + secure;
  }
  apply(root.getAttribute("data-theme") === "dark" ? "dark" : "light");
  buttons.forEach(function (b) {
    b.addEventListener("click", function () {
      var next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
      save(next);
      apply(next);
    });
  });
  if (window.matchMedia) {
    var mq = window.matchMedia("(prefers-color-scheme: dark)");
    var follow = function (e) { if (!saved()) apply(e.matches ? "dark" : "light"); };
    if (mq.addEventListener) mq.addEventListener("change", follow);
    else if (mq.addListener) mq.addListener(follow);
  }
})();
