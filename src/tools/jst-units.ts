/** Local government units by name or TERYT code, from the census in src/jst-index.ts. */
import { JST, JST_INDEX_DATE, type JstRow } from "../jst-index.js";
import { fold, InputError } from "./shared.js";

const TYPES: Record<string, string> = {
  GM: "gmina miejska",
  GW: "gmina wiejska",
  GMW: "gmina miejsko-wiejska",
  MNP: "miasto na prawach powiatu",
  P: "powiat",
  W: "województwo",
  dzielnica: "dzielnica Warszawy",
};

const BY_TERYT = new Map(JST.map((row) => [row[0], row]));

// First match wins, so a longer phrase stands before the one it starts with.
const TYPE_WORDS: [RegExp, string[]][] = [
  [/^(?:powiat|starostwo(?: powiatowe)?)\s+/, ["P"]],
  [/^(?:wojewodztwo|urzad marszalkowski(?: wojewodztwa)?)\s+/, ["W"]],
  [/^(?:(?:urzad )?miasta i gminy|miasto i gmina|gmina i miasto)\s+/, ["GMW", "GM"]],
  [/^(?:miasto(?: stoleczne)?|m\.\s?st\.|urzad miasta|gmina miejska)\s+/, ["GM", "MNP", "GMW"]],
  [/^(?:gmina(?: wiejska)?|urzad gminy|wojt gminy)\s+/, ["GW", "GMW", "GM"]],
  [/^dzielnica\s+/, ["dzielnica"]],
];

/** Units matching a TERYT prefix or a name; exact names first. */
export function findUnits(query: string): JstRow[] {
  const q = query.trim();
  if (/^\d{2,7}$/.test(q)) return JST.filter((row) => row[0].startsWith(q));
  let name = fold(q).replace(/\s+/g, " ");
  let types: string[] | undefined;
  for (const [re, t] of TYPE_WORDS) {
    if (re.test(name)) {
      name = name.replace(re, "");
      types = t;
      break;
    }
  }
  const pool = types ? JST.filter((row) => types.includes(row[2])) : JST;
  const folded = (row: JstRow) => fold(row[1]).replace(/^(powiat|wojewodztwo) /, "");
  const exact = pool.filter((row) => folded(row) === name || fold(row[1]) === name);
  if (exact.length) return exact;
  // "Gmina Tarnów" is the rural one, but "Gmina Kraków" can only be the city with powiat rights.
  const city = types?.includes("GW") ? JST.filter((row) => row[2] === "MNP" && folded(row) === name) : [];
  return city.length ? city : pool.filter((row) => folded(row).includes(name));
}

/** Code, name and place of a unit in the administrative division. */
export function unitPlace([teryt, name, type]: JstRow) {
  return {
    teryt,
    name,
    type: TYPES[type] ?? type,
    powiat: type === "P" || type === "W" || type === "MNP" ? undefined : BY_TERYT.get(`${teryt.slice(0, 4)}000`)?.[1],
    wojewodztwo: type === "W" ? undefined : BY_TERYT.get(`${teryt.slice(0, 2)}00000`)?.[1],
  };
}

/** The one census unit for a name or TERYT; several or none raise an InputError naming the source. */
export function chooseUnit(jednostka: string, source: string): JstRow {
  const found = findUnits(jednostka);
  if (found.length === 1) return found[0];
  if (!found.length) {
    throw new InputError(`${source}: nie znaleziono jednostki „${jednostka}” w spisie ${JST_INDEX_DATE}. Podaj nazwę gminy, powiatu lub województwa w mianowniku albo kod TERYT.`);
  }
  const list = found.slice(0, 12).map((row) => {
    const { teryt, name, type, powiat, wojewodztwo } = unitPlace(row);
    return `${teryt} ${name} (${[type, powiat, wojewodztwo].filter(Boolean).join(", ")})`;
  });
  throw new InputError(`${source}: „${jednostka}” pasuje do ${found.length} jednostek. Podaj kod TERYT jako jednostka: ${list.join("; ")}${found.length > 12 ? "; …" : ""}`);
}
