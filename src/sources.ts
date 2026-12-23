/**
 * Catalogue of data sources and thematic groups.
 *
 * Lets users enable a subset of the tools (`--sources=nauka,prawo` or the
 * POLISH_ACADEMIC_SOURCES env var). The full tool list
 * overflows small local models and exceeds tool caps in some clients
 * (Cursor ~40, Windsurf 100, VS Code 128). With no selection every source is on,
 * so the default tool list stays stable.
 *
 * When adding a new database: add it here and map its register function in
 * `src/server.ts` (the compiler enforces the mapping).
 */

export const SOURCE_GROUPS = {
  nauka: "publikacje, katalog Biblioteki Narodowej, repozytoria uczelni, dane badawcze, profile naukowców, repozytoria danych (re3data), katalogi bibliotek (KVK), korpusy (CLARIN-PL), graf wiedzy WikiHum, projekty NCN i UE (CORDIS)",
  dane: "statystyka GUS (BDL, DBW, SMUP) i Eurostat, dane.gov.pl, kursy NBP, pogoda i wody (IMGW), jakość powietrza (GIOŚ), kolejki i umowy NFZ, rejestr leków, pomoc publiczna (SUDOP), adresy, działki i usługi mapowe (GUGiK), plany zagospodarowania, formy ochrony przyrody (GDOŚ), Biuletyny Informacji Publicznej (BIP, SSDIP), Otwarte Dane, MSIP i Strategia Krakowa",
  prawo: "akty prawne (ISAP, eli.gov.pl), prawo miejscowe (dzienniki wojewódzkie), prawo UE (EUR-Lex), interpretacje podatkowe (EUREKA), prace Sejmu, orzeczenia sądów (SAOS), katalog Biblioteki Sejmowej, firmy i organizacje (KRS), wykaz podatników VAT, zamówienia (BZP, TED, Baza Konkurencyjności)",
  normy: "normy i Polski Komitet Normalizacyjny",
  kultura: "literatura, film, fotografia, plakat, archiwa, sztuka, muzea, Polona, nuty (IMSLP), rejestr zabytków (NID)",
} as const;

export type SourceGroup = keyof typeof SOURCE_GROUPS;

export interface SourceDescriptor {
  id: string;
  group: SourceGroup;
  name: string;
  requiresAuth?: boolean;
  /** Not offered by the hosted Worker: per-IP limits or files too big for it. */
  localOnly?: boolean;
}

export const SOURCES = [
  { id: "bn", group: "nauka", name: "Biblioteka Nauki" },
  { id: "katalog_bn", group: "nauka", name: "Katalog Biblioteki Narodowej (BN Data)" },
  { id: "rcin", group: "nauka", name: "RCIN — Repozytorium Cyfrowe Instytutów Naukowych" },
  { id: "ruj", group: "nauka", name: "Repozytorium Uniwersytetu Jagiellońskiego" },
  { id: "agh", group: "nauka", name: "Repozytorium AGH" },
  { id: "amu", group: "nauka", name: "Repozytorium UAM" },
  { id: "uafm", group: "nauka", name: "Repozytorium UAFM" },
  { id: "dspace", group: "nauka", name: "Repozytoria uczelni DSpace (UW, KUL, UR, UMK, Lublin, Łódź)" },
  { id: "icm", group: "nauka", name: "Otwarte Dane Badawcze ICM UW" },
  { id: "rodbuk", group: "nauka", name: "RODBuK" },
  { id: "repod", group: "nauka", name: "RePOD" },
  { id: "dvuw", group: "nauka", name: "Dane Badawcze UW" },
  { id: "arxiv", group: "nauka", name: "arXiv — preprinty" },
  { id: "core", group: "nauka", name: "CORE — agregator publikacji open access" },
  { id: "ore", group: "nauka", name: "Open Research Europe (ore.eu)" },
  { id: "f1000", group: "nauka", name: "F1000Research" },
  { id: "polon", group: "nauka", name: "POL-on / RAD-on" },
  { id: "pbn", group: "nauka", name: "Polska Bibliografia Naukowa (wymaga kluczy)", requiresAuth: true },
  { id: "ludzie", group: "nauka", name: "Ludzie Nauki" },
  { id: "baztol", group: "nauka", name: "BazTOL (Politechnika Poznańska)" },
  { id: "sum", group: "nauka", name: "Katalog Biblioteki ŚUM" },
  { id: "ppm", group: "nauka", name: "Polska Platforma Medyczna" },
  { id: "re3data", group: "nauka", name: "re3data — rejestr repozytoriów danych badawczych" },
  { id: "kvk", group: "nauka", name: "KVK — Karlsruher Virtueller Katalog", localOnly: true },
  { id: "clarin", group: "nauka", name: "CLARIN-PL — korpusy językowe" },
  { id: "wikihum", group: "nauka", name: "WikiHum — graf wiedzy DARIAH-PL" },
  { id: "ncn", group: "nauka", name: "NCN — projekty badawcze Narodowego Centrum Nauki" },
  { id: "cordis", group: "nauka", name: "CORDIS — projekty badawcze UE" },
  { id: "uprp", group: "nauka", name: "Urząd Patentowy RP (wymaga klucza)", requiresAuth: true, localOnly: true },
  { id: "dane", group: "dane", name: "dane.gov.pl" },
  { id: "niw_opp", group: "dane", name: "NIW — Wykaz OPP uprawnionych do 1,5%" },
  { id: "bdl", group: "dane", name: "Bank Danych Lokalnych GUS" },
  { id: "dbw", group: "dane", name: "GUS — Dziedzinowe Bazy Wiedzy" },
  { id: "smup", group: "dane", name: "SMUP — wskaźniki usług publicznych GUS dla gmin, powiatów i województw" },
  { id: "imgw", group: "dane", name: "IMGW-PIB" },
  { id: "nbp", group: "dane", name: "NBP — kursy walut i ceny złota" },
  { id: "gios", group: "dane", name: "GIOŚ — jakość powietrza" },
  { id: "eurostat", group: "dane", name: "Eurostat" },
  { id: "nfz", group: "dane", name: "NFZ — kolejki i umowy" },
  { id: "rpl", group: "dane", name: "Rejestr Produktów Leczniczych" },
  { id: "sudop", group: "dane", name: "SUDOP — pomoc publiczna (UOKiK)" },
  { id: "gugik", group: "dane", name: "GUGiK — adresy, działki i usługi mapowe samorządów" },
  // Workerowi rejestr odpowiada HTTP 400 (IPv6 w X-Forwarded-For od Cloudflare), więc działa zdalnie tylko przez cloud/executor.
  { id: "urbanistyka", group: "dane", name: "Rejestr Urbanistyczny — plany miejscowe i ogólne gmin" },
  { id: "gdos", group: "dane", name: "GDOŚ — formy ochrony przyrody" },
  { id: "bip", group: "dane", name: "BIP — Biuletyny Informacji Publicznej gmin, powiatów, województw i instytucji" },
  { id: "ssdip", group: "dane", name: "SSDIP — zamówienia i oferty pracy małych jednostek publicznych" },
  { id: "rspo", group: "dane", name: "RSPO — szkoły i placówki (wymaga dostępu)", requiresAuth: true, localOnly: true },
  { id: "krakow_od", group: "dane", name: "Otwarte Dane Miasta Krakowa" },
  { id: "krakow_msip", group: "dane", name: "MSIP Kraków — Miejski System Informacji Przestrzennej" },
  { id: "krakow_strategia", group: "dane", name: "Strategia Krakowa — Bank Informacji o Mieście i Metropolii" },
  { id: "isap", group: "prawo", name: "ISAP / ELI API Sejmu" },
  { id: "eli", group: "prawo", name: "ELI — akty prawne (eli.gov.pl)" },
  { id: "saos", group: "prawo", name: "SAOS — orzeczenia sądów" },
  { id: "bs_sejm", group: "prawo", name: "Biblioteka Sejmowa" },
  { id: "krs", group: "prawo", name: "KRS — firmy, stowarzyszenia i fundacje" },
  { id: "vat", group: "prawo", name: "Wykaz podatników VAT (biała lista)", localOnly: true },
  { id: "sejm", group: "prawo", name: "Sejm RP — procesy, interpelacje, głosowania" },
  { id: "dzienniki", group: "prawo", name: "Wojewódzkie dzienniki urzędowe" },
  { id: "bzp", group: "prawo", name: "Biuletyn Zamówień Publicznych" },
  { id: "ted", group: "prawo", name: "TED — unijne ogłoszenia o zamówieniach" },
  { id: "bk", group: "prawo", name: "Baza Konkurencyjności — zapytania ofertowe z Funduszy Europejskich" },
  { id: "eureka", group: "prawo", name: "EUREKA — interpretacje podatkowe i celne" },
  { id: "eurlex", group: "prawo", name: "EUR-Lex — prawo Unii Europejskiej" },
  { id: "ceidg", group: "prawo", name: "CEIDG — działalności gospodarcze (wymaga klucza)", requiresAuth: true, localOnly: true },
  { id: "pkn", group: "normy", name: "PKN — www.pkn.pl" },
  { id: "wiedza", group: "normy", name: "WIEDZA — katalog norm PKN" },
  { id: "wolnelektury", group: "kultura", name: "Wolne Lektury" },
  { id: "ninateka", group: "kultura", name: "Ninateka" },
  { id: "gapla", group: "kultura", name: "Gapla — plakat filmowy" },
  { id: "fototeka", group: "kultura", name: "Fototeka FINA" },
  { id: "filmpolski", group: "kultura", name: "FilmPolski.pl" },
  { id: "fototekaslaska", group: "kultura", name: "Fototeka Śląska" },
  { id: "fn_repo", group: "kultura", name: "Repozytorium Filmoteki Narodowej" },
  { id: "nac", group: "kultura", name: "Narodowe Archiwum Cyfrowe" },
  { id: "pauart", group: "kultura", name: "PAUart" },
  { id: "blz", group: "kultura", name: "Baza Legalnych Źródeł" },
  { id: "dokumenty_slaska", group: "kultura", name: "Dokumenty Śląska" },
  { id: "jbc", group: "kultura", name: "Jagiellońska Biblioteka Cyfrowa (JBC UJ)" },
  { id: "sbc", group: "kultura", name: "Śląska Biblioteka Cyfrowa (SBC)" },
  { id: "bcuwr", group: "kultura", name: "Biblioteka Cyfrowa Uniwersytetu Wrocławskiego (BCUWr)" },
  { id: "fbc", group: "kultura", name: "Federacja Bibliotek Cyfrowych PIONIER (FBC)" },
  { id: "pbm", group: "kultura", name: "Polska Biblioteka Muzyczna" },
  { id: "swa", group: "kultura", name: "Szukaj w Archiwach" },
  { id: "ank", group: "kultura", name: "Archiwum Narodowe w Krakowie — Zbiory online" },
  { id: "karta", group: "kultura", name: "Biblioteka Cyfrowa Ośrodka KARTA" },
  { id: "gwa", group: "kultura", name: "Genealogia w Archiwach" },
  // Arkusz GENEA ma po rozpakowaniu 75 MB; w Workerze (128 MB) przekracza limit pamięci.
  { id: "plock_genea", group: "kultura", name: "AP Płock — Baza GENEA", localOnly: true },
  { id: "ekartoteka", group: "kultura", name: "e-kartoteka — Kartoteka ewidencji ludności Poznania" },
  { id: "archiwum_powstania", group: "kultura", name: "Archiwum Powstania Wielkopolskiego" },
  { id: "warszawa_ap", group: "kultura", name: "AP Warszawa — Ekshumacje, RHA, Grodzisk, Łowicz, Pułtusk" },
  { id: "zamosc_ap", group: "kultura", name: "AP Zamość — Ludność Zamościa" },
  { id: "archiwa_jency", group: "kultura", name: "Archiwa Państwowe — Baza Jeńców Wojennych" },
  { id: "archiwa_dziedzictwo", group: "kultura", name: "Archiwa Państwowe — Baza Dziedzictwo" },
  { id: "straty", group: "kultura", name: "Straty.pl — Ofiary represji pod okupacją niemiecką (IPN)" },
  { id: "agad", group: "kultura", name: "AGAD — Metrykalia, Inwentarze, Dorpat, Michalewicz, Luceoria, Cmentarze" },
  { id: "postdiploma", group: "kultura", name: "Postdiploma.pl — Politechnika Ryska i Extranea" },
  { id: "lublin_ap", group: "kultura", name: "AP Lublin — Księgi Meldunkowe (Lublin, Kock, Radzyń)" },
  { id: "opole_ap", group: "kultura", name: "AP Opole — Baza Danych Archiwalnych" },
  { id: "piotrkow_ap", group: "kultura", name: "AP Piotrków Trybunalski — Indeksy Archiwalne" },
  { id: "polona", group: "kultura", name: "Polona — Biblioteka Narodowa" },
  { id: "mnk", group: "kultura", name: "Muzeum Narodowe w Krakowie — zbiory cyfrowe" },
  { id: "mnw", group: "kultura", name: "Muzeum Narodowe w Warszawie — zbiory cyfrowe" },
  { id: "imslp", group: "kultura", name: "IMSLP — biblioteka nut Petrucciego" },
  { id: "europeana", group: "kultura", name: "Europeana (wymaga klucza)", requiresAuth: true },
  { id: "nid", group: "kultura", name: "NID — rejestr zabytków", localOnly: true },
] as const satisfies readonly SourceDescriptor[];

export type SourceId = (typeof SOURCES)[number]["id"];

/** Sources the hosted Worker offers. */
export const HOSTED_SOURCE_IDS: SourceId[] = SOURCES.filter((s) => !("localOnly" in s)).map((s) => s.id);

/** Env var read when `--sources` is not passed on the command line. */
export const SOURCES_ENV = "POLISH_ACADEMIC_SOURCES";

export interface SourceSelection {
  /** Enabled source ids, in catalogue order. */
  ids: SourceId[];
  /** Tokens that matched neither a group nor a source id. */
  unknown: string[];
}

const ALL_TOKENS = new Set(["all", "wszystko", "*"]);

function expandToken(token: string): SourceId[] | null {
  if (ALL_TOKENS.has(token)) return SOURCES.map((s) => s.id);
  if (token in SOURCE_GROUPS) return SOURCES.filter((s) => s.group === token).map((s) => s.id);
  const source = SOURCES.find((s) => s.id === token);
  return source ? [source.id] : null;
}

/**
 * Parse a selection such as "nauka,prawo", "bn isap", or "all,-saos".
 * A leading "-" or "!" excludes a group or source. Undefined or empty input
 * selects everything.
 */
export function parseSourceSelection(spec: string | undefined): SourceSelection {
  const tokens = (spec ?? "")
    .split(/[\s,;]+/)
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);

  const include = new Set<SourceId>();
  const exclude = new Set<SourceId>();
  const unknown: string[] = [];
  let sawInclude = false;

  for (const raw of tokens) {
    const negated = raw.startsWith("-") || raw.startsWith("!");
    // Accept "fn-repo" as well as "fn_repo"; leading "-" is the exclusion marker.
    const token = (negated ? raw.slice(1) : raw).replace(/-/g, "_");
    const expanded = expandToken(token);
    if (!expanded) {
      unknown.push(raw);
      continue;
    }
    if (negated) {
      expanded.forEach((id) => exclude.add(id));
    } else {
      sawInclude = true;
      expanded.forEach((id) => include.add(id));
    }
  }

  const base = sawInclude ? include : new Set<SourceId>(SOURCES.map((s) => s.id));
  const ids = SOURCES.map((s) => s.id).filter((id) => base.has(id) && !exclude.has(id));
  return { ids, unknown };
}

/** Groups that have at least one enabled source, in catalogue order. */
export function groupsOf(ids: readonly SourceId[]): SourceGroup[] {
  const enabled = new Set(ids);
  return (Object.keys(SOURCE_GROUPS) as SourceGroup[]).filter((group) =>
    SOURCES.some((s) => s.group === group && enabled.has(s.id)),
  );
}
