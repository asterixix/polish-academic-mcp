// Client-side filtering of server-rendered lists. Markup contract: a [data-filter] root holding
// [data-filter-query|group|source] controls, [data-item] rows, [data-filter-count] and [data-filter-empty].

/** Case and diacritic insensitive, so "lodz" finds "Łódź". */
export function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/ł/g, "l");
}

export function initFilters() {
  for (const root of document.querySelectorAll<HTMLElement>("[data-filter]")) {
    const items = [...root.querySelectorAll<HTMLElement>("[data-item]")].map((el) => ({
      el,
      text: fold(el.dataset.search ?? el.textContent ?? ""),
    }));
    const count = root.querySelector("[data-filter-count]");
    const empty = root.querySelector<HTMLElement>("[data-filter-empty]");
    const value = (key: string) =>
      root.querySelector<HTMLInputElement>(
        `input[data-filter-${key}]:not([type=radio]), input[data-filter-${key}]:checked, select[data-filter-${key}]`,
      )?.value ?? "";

    const apply = () => {
      const group = value("group");
      const sources = root.querySelector<HTMLSelectElement>("select[data-filter-source]");
      if (sources) {
        for (const option of sources.options) {
          option.hidden = Boolean(group && option.dataset.group && option.dataset.group !== group);
        }
        if (sources.selectedOptions[0]?.hidden) sources.value = "";
      }
      const source = value("source");
      const query = fold(value("query").trim());
      let visible = 0;
      for (const { el, text } of items) {
        const show =
          (!group || el.dataset.group === group) &&
          (!source || el.dataset.source === source) &&
          (!query || text.includes(query));
        el.hidden = !show;
        if (show) visible += 1;
      }
      if (count) count.textContent = String(visible);
      if (empty) empty.hidden = visible > 0;
    };

    root.addEventListener("input", apply);
    root.addEventListener("change", apply);
    // Browsers restore field values on back navigation without firing events.
    window.addEventListener("pageshow", apply);
  }
}

/** Opens the <details> card addressed by the URL hash, e.g. /docs#baza-ruj. */
export function openHashTarget() {
  const open = () => {
    const el = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (el instanceof HTMLDetailsElement) el.open = true;
  };
  open();
  window.addEventListener("hashchange", open);
}
