/* First paint: put the saved look on <html> before any CSS loads, so the page never flashes the wrong
   colours. Reads the copy that mirrorAppearance() keeps in localStorage["reader:appearance"]:
   { mode, look, tones: { pocket, studio, app }, size, leading, width, justify, font, dim,
     comfort: { letter, word, para, contrast } }. The app then applies the real settings (applyAppearance). Keep in step with src/reader/appearance.ts. Never throws. */
(function () {
  try {
    var html = document.documentElement;
    var obj = function (v) { return v && typeof v === "object" && !Array.isArray(v) ? v : {}; };
    var s = {};
    try { s = obj(JSON.parse(localStorage.getItem("reader:appearance") || "{}")); } catch (e) {}
    var reading = /^#\/read\//.test(location.hash);
    var view = "app";
    if (reading) {
      // With a finger on a small screen the shorter side counts, so a phone on its side keeps its look (layouts.ts).
      var short = Math.min((window.screen || {}).width || 9999, (window.screen || {}).height || 9999);
      var narrow = window.innerWidth < 640 || (short < 640 && !!window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
      view = s.look === "pocket" || s.look === "studio" ? s.look : narrow ? "pocket" : "studio";
    }
    var mode = s.mode === "light" || s.mode === "dark" || s.mode === "eyesafe" ? s.mode : "light";
    if (s.mode === "auto") {
      try { mode = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"; } catch (e) {}
    }
    var defaults = {
      app: { light: "white", dark: "night", eyesafe: "amber" },
      pocket: { light: "white", dark: "black", eyesafe: "amber" },
      studio: { light: "white", dark: "night", eyesafe: "ember" }
    };
    var tones = obj(obj(s.tones)[view]);
    // Same attributes as applyAppearance(): data-view is "reader" or "app", data-look names the reading look.
    html.setAttribute("data-view", view === "app" ? "app" : "reader");
    if (view !== "app") html.setAttribute("data-look", view);
    html.setAttribute("data-mode", mode);
    html.setAttribute("data-theme", typeof tones[mode] === "string" ? tones[mode] : defaults[view][mode]);
    if (reading) {
      var font = obj(s.font)[view];
      if (typeof font === "string") html.setAttribute("data-font", font);
      if (typeof s.leading === "string") html.setAttribute("data-leading", s.leading);
      if (typeof s.width === "string") html.setAttribute("data-width", s.width);
      if (typeof s.justify === "boolean") html.setAttribute("data-justify", s.justify ? "on" : "off");
      if (typeof s.size === "number") html.style.setProperty("--fs", s.size + "px");
      if (typeof s.dim === "number") html.style.setProperty("--dim", String(s.dim));
      var comfort = obj(s.comfort);
      if (typeof comfort.para === "string") html.setAttribute("data-para", comfort.para);
      if (typeof comfort.contrast === "string") html.setAttribute("data-contrast", comfort.contrast);
      if (typeof comfort.letter === "number" && comfort.letter > 0) html.style.setProperty("--letter", comfort.letter + "em");
      if (typeof comfort.word === "number" && comfort.word > 0) html.style.setProperty("--word", comfort.word + "em");
    }
  } catch (e) { /* the app applies the settings again once it loads */ }
})();

/* "Try again" on the page the app never took over (index.html). Sent as a form it only jumps within the page when the
   address names a place (#/read/…), and it drops what was shared to the app (?share-…). This asks for the page again. */
document.addEventListener("submit", function (e) {
  if (e.target.className !== "starting") return;
  e.preventDefault();
  location.reload();
});
