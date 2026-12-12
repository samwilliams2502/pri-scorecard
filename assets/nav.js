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
