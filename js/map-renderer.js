/**
 * map-renderer.js
 * Renders a lightweight interactive SVG map from a data-driven map file
 * (see data/maps/*.json). No build tools, no dependencies — plain SVG.
 *
 * Map data format:
 * {
 *   "viewBox": "x y w h",
 *   "countries": { "<countryId>": "<svg path d>", ... },  // quiz-relevant, interactive
 *   "context": { "<id>": "<svg path d>", ... }             // neighbouring landmass, decorative
 * }
 */

const SVG_NS = "http://www.w3.org/2000/svg";

export async function renderCountryMap(container, mapId) {
  const res = await fetch(`data/maps/${mapId}.json`);
  if (!res.ok) throw new Error(`Не удалось загрузить карту "${mapId}"`);
  const map = await res.json();

  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", map.viewBox);
  svg.setAttribute("class", "country-map");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "Карта");

  const paths = new Map(); // countryId -> <path>

  // Context landmass first (drawn underneath, non-interactive)
  for (const [id, d] of Object.entries(map.context || {})) {
    const p = document.createElementNS(SVG_NS, "path");
    p.setAttribute("d", d);
    p.setAttribute("class", "map-context");
    svg.appendChild(p);
  }

  // Interactive quiz countries
  for (const [id, d] of Object.entries(map.countries || {})) {
    const p = document.createElementNS(SVG_NS, "path");
    p.setAttribute("d", d);
    p.setAttribute("class", "map-country");
    p.dataset.countryId = id;
    const title = document.createElementNS(SVG_NS, "title");
    title.textContent = "?";
    p.appendChild(title);
    svg.appendChild(p);
    paths.set(id, p);
  }

  container.innerHTML = "";
  container.appendChild(svg);

  return {
    svg,
    /** Give a path its human-readable name (used as the hover tooltip). */
    setName(countryId, name) {
      const p = paths.get(countryId);
      if (!p) return;
      const title = p.querySelector("title");
      if (title) title.textContent = name;
    },
    /** Mark a country as correctly guessed. */
    markFound(countryId) {
      const p = paths.get(countryId);
      if (!p) return;
      p.classList.remove("missed");
      p.classList.add("found");
    },
    /** Mark a country as missed (no correct answer given). */
    markMissed(countryId) {
      const p = paths.get(countryId);
      if (!p || p.classList.contains("found")) return;
      p.classList.add("missed");
    },
    reset() {
      paths.forEach((p) => p.classList.remove("found", "missed"));
    },
  };
}
