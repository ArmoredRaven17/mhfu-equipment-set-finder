// theme.js — the MHFU colour themes, shared with the other MHFU apps (same
// names, colours and monster icons as the MHFU Hunting Log). A saved theme is
// a bare hex under "mhfu-sets-theme".
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const COLORS = [
    ["Teostra", "#570B0B"], ["Rathalos", "#b51717"],
    ["Cephadrome", "#783E0F"], ["D. Hermitaur", "#C7620E", "Daimyo Hermitaur"],
    ["Tigrex", "#74631D"], ["Rajang", "#9C8328"],
    ["E. Congalala", "#436713", "Emerald Congalala"], ["Gendrome", "#67922E"],
    ["G. Plesioth", "#0B570F", "Green Plesioth"], ["Rathian", "#39993E"],
    ["Basarios", "#14503d"], ["B. Yian Kut-Ku", "#279773", "Blue Yian Kut-Ku"],
    ["A. Rathalos", "#0C5D68", "Azure Rathalos"], ["Kirin", "#118898"],
    ["S. Ceanataur", "#005984", "Shogun Ceanataur"], ["Plesioth", "#0080c1"],
    ["Lunastra", "#0B2757"], ["Velocidrome", "#0b3f97"],
    ["P. Gypceros", "#1F0B57", "Purple Gypceros"], ["Plum D. Hermitaur", "#4e2fa2", "Plum Daimyo Hermitaur"],
    ["Yian Garuga", "#62008f"], ["Chameleos", "#8e50ab"],
    ["P. Rathian", "#D4358C", "Pink Rathian"], ["Congalala", "#C8679D"],
    ["Akantor", "#5a411f"], ["Diablos", "#997c54"],
    ["Gravios", "#835A32"], ["Bulldrome", "#B17A47"],
    ["K. Daora", "#505358", "Kushala Daora"], ["S. Rathalos", "#7C879B", "Silver Rathalos"],
    ["Forbidden", "#1E2025", "Question Mark"],
  ];
  // Retired hexes remap on read (a saved theme is a bare hex). Kept identical to the other apps.
  const LEGACY_HEX = {
    "#C8A319": "#74631D", "#57470B": "#74631D", "#5E4D0C": "#74631D",
    "#574916": "#74631D", "#68581A": "#74631D",
    "#F1D364": "#9C8328", "#B59417": "#9C8328", "#C39F19": "#9C8328",
    "#BEA031": "#9C8328",
    "#C65900": "#783E0F", "#FC933E": "#C7620E",
    "#68360D": "#783E0F", "#B5590D": "#C7620E",
    "#3A9B3F": "#39993E", "#2DAE85": "#279773",
    "#D84696": "#D4358C", "#CE79A8": "#C8679D",
    "#B57C45": "#835A32", "#CFAA87": "#B17A47",
    "#AEB5C1": "#7C879B",
  };
  const migrateHex = (h) => (h && LEGACY_HEX[h.toUpperCase()]) || h;
  const COLORS_HEX = Object.fromEntries(COLORS.map(([name, hex]) => [hex.toUpperCase(), name]));
  const COLORS_ICON = Object.fromEntries(COLORS.filter(c => c[2]).map(([name, , icon]) => [name, icon]));


  const ICON_DIR = "assets/MonsterIcons/MHFU-";
  const FALLBACK_ICON = ICON_DIR + "Question_Mark_Icon.png";
  const monsterIcon = name => ICON_DIR + (name || "").replace(/ /g, "_") + "_Icon.png";

  const hexRgb = (h) => { h = h.replace("#", ""); return [0, 2, 4].map(i => parseInt(h.substr(i, 2), 16)); };
  const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));
  const clamp01 = (n) => Math.max(0, Math.min(1, n));
  const rgbToHsl = ([r, g, b]) => {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    const l = (max + min) / 2;
    if (d === 0) return [0, 0, l];
    const s = d / (1 - Math.abs(2 * l - 1));
    const h = max === r ? ((g - b) / d + (g < b ? 6 : 0)) / 6
            : max === g ? ((b - r) / d + 2) / 6
            :             ((r - g) / d + 4) / 6;
    return [h, s, l];
  };
  const hslToRgb = ([h, s, l]) => {
    const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h * 6) % 2 - 1)), m = l - c / 2;
    const hi = Math.floor(h * 6) % 6;
    const [r, g, b] = hi === 0 ? [c, x, 0] : hi === 1 ? [x, c, 0] : hi === 2 ? [0, c, x]
                    : hi === 3 ? [0, x, c] : hi === 4 ? [x, 0, c] : [c, 0, x];
    return [r + m, g + m, b + m].map(v => clamp(v * 255));
  };
  // darken/lighten only nudge lightness in HSL space, so the hue and saturation of the
  // chosen theme color are preserved — every derived shade stays "in family."
  const darken = (rgb, f) => { const [h, s, l] = rgbToHsl(rgb); return hslToRgb([h, s, clamp01(l * f)]); };
  const lighten = (rgb, b) => { const [h, s, l] = rgbToHsl(rgb); return hslToRgb([h, s, clamp01(l + (1 - l) * b)]); };
  const css = (rgb) => `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;


  // Every shade is a fixed multiple of the chosen colour's lightness, with the
  // same factors as the GU Set Builder, whose stylesheet this app uses.
  const THEME_KEY = "mhfu-sets-theme";
  function applyTheme(hex) {
    const c = hexRgb(hex), r = document.documentElement.style;
    r.setProperty("--bg", css(darken(c, .70)));
    r.setProperty("--bg1", css(darken(c, .80)));
    r.setProperty("--grid-bg", css(darken(c, .35)));
    r.setProperty("--content-bg", css(darken(c, .55)));
    r.setProperty("--panel-bg", css(darken(c, .40)));
    r.setProperty("--bg2", css(darken(c, .95)));
    r.setProperty("--nav-bg", css(darken(c, .85)));
    r.setProperty("--control-bg", css(darken(c, .34)));
    r.setProperty("--control-bg-hover", css(darken(c, .42)));
    r.setProperty("--control-active", css(darken(c, .24)));
    r.setProperty("--accent", css(darken(c, .7)));
    r.setProperty("--accent-hover", css(lighten(c, .4)));
    try { localStorage.setItem(THEME_KEY, hex); } catch (e) { /* storage may be off */ }
    document.querySelectorAll(".swatch").forEach(s => s.classList.toggle("sel", s.dataset.hex === hex));
    const titleIcon = document.querySelector(".title-icon");
    if (titleIcon) {
      const name = COLORS_HEX[hex.toUpperCase()];
      titleIcon.src = name ? monsterIcon(COLORS_ICON[name] || name) : FALLBACK_ICON;
      titleIcon.onerror = () => { titleIcon.src = FALLBACK_ICON; titleIcon.onerror = null; };
    }
  }
  function buildSwatches() {
    const wrap = $("swatches");
    wrap.textContent = "";
    for (const [name, hex] of COLORS) {
      const d = document.createElement("div");
      d.className = "swatch";
      d.dataset.hex = hex;
      d.style.background = hex;
      d.title = name;
      const img = document.createElement("img");
      img.className = "swatch-icon";
      img.src = monsterIcon(COLORS_ICON[name] || name);
      img.alt = "";
      img.addEventListener("error", () => { img.src = FALLBACK_ICON; }, { once: true });
      const label = document.createElement("span");
      label.textContent = name;
      d.append(img, label);
      d.addEventListener("click", () => applyTheme(hex));
      wrap.appendChild(d);
    }
  }

  const DEFAULT_THEME = "#1E2025";
  let saved = DEFAULT_THEME;
  try { saved = migrateHex(localStorage.getItem(THEME_KEY)) || saved; } catch (e) { /* storage may be off */ }
  if (!COLORS_HEX[String(saved).toUpperCase()]) saved = DEFAULT_THEME;
  buildSwatches();
  applyTheme(saved);
})();
