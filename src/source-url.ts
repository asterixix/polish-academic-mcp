// Public endpoints that serve documents from the supported sources.
const DOCUMENT_HOSTS = new Set([
  "agad.gov.pl", "ank.gov.pl", "api-krs.ms.gov.pl", "api.core.ac.uk",
  "api.dane.gov.pl", "api.repo.agh.edu.pl", "api.sejm.gov.pl", "api.um.krakow.pl",
  "archiwa.gov.pl", "archiwum.plock.ap.gov.pl", "archiwumpowstania.pl", "arxiv.org",
  "baza.opole.ap.gov.pl", "bazalegalnychzrodel.pl", "baztol.library.put.poznan.pl",
  "bdl.stat.gov.pl", "bibliotekacyfrowa.pl", "bibliotekanauki.pl", "bip.krakow.pl",
  "bs.sejm.gov.pl", "core.ac.uk", "cracow.rodbuk.pl", "dane.gov.pl",
  "dane.icm.edu.pl", "danepubliczne.imgw.pl", "data.bn.org.pl", "dlibra.karta.org.pl",
  "dokumentyslaska.pl", "dziennikustaw.gov.pl", "e-kartoteka.net", "eli.gov.pl", "export.arxiv.org",
  "f1000research.com", "fbc.pionier.net.pl", "filmpolski.pl", "fototeka.fn.org.pl",
  "fototekaslaska.pl", "gapla.fn.org.pl", "genealogiawarchiwach.pl", "isap.sejm.gov.pl",
  "jbc.bj.uj.edu.pl", "katalog.sum.edu.pl", "lublin.ap.gov.pl", "ludzie.nauka.gov.pl",
  "monitorpolski.gov.pl", "msip.krakow.pl", "msip.um.krakow.pl", "msip3.um.krakow.pl",
  "nac.gov.pl", "ninateka.pl", "niw.gov.pl", "open.icm.edu.pl", "ore.eu",
  "otwartedane.um.krakow.pl", "pauart.pl", "pbn.nauka.gov.pl", "photos.szukajwarchiwach.gov.pl",
  "piotrkow-tryb.ap.gov.pl",
  "pkn.pl", "plikimpi.krakow.pl", "polskabibliotekamuzyczna.pl", "postdiploma.pl",
  "ppm.edu.pl", "prs.ms.gov.pl", "radon.nauka.gov.pl", "rcin.org.pl", "repo.agh.edu.pl",
  "repod.icm.edu.pl", "repozytorium.amu.edu.pl", "repozytorium.fn.org.pl",
  "repozytorium.uafm.edu.pl", "rodbuk.pl", "ruj.uj.edu.pl", "saos.org.pl", "sbc.org.pl",
  "stat.gov.pl", "strategia.krakow.pl", "straty.pl", "svs.stat.gov.pl",
  "szukajwarchiwach.gov.pl", "warszawa.ap.gov.pl", "wiedza.pkn.pl", "wolnelektury.pl",
  "zamosc.ap.gov.pl",
  "danebadawcze.uw.edu.pl", "dziennik.lodzkie.eu", "dzienniki.luw.pl",
  "dzienniki.slask.eu", "duwo.opole.uw.gov.pl", "e-dziennik.szczecin.uw.gov.pl",
  "edziennik.bialystok.uw.gov.pl", "edziennik.gdansk.uw.gov.pl", "edziennik.kielce.uw.gov.pl",
  "edziennik.lublin.uw.gov.pl", "edziennik.malopolska.uw.gov.pl", "edziennik.mazowieckie.pl",
  "edziennik.paa.gov.pl", "edziennik.poznan.uw.gov.pl", "edziennik.rzeszow.uw.gov.pl",
  "edzienniki.bydgoszcz.uw.gov.pl", "edzienniki.duw.pl", "edzienniki.olsztyn.uw.gov.pl",
  "polona.pl", "repozytorium.kul.pl", "repozytorium.p.lodz.pl",
  "repozytorium.umk.pl", "repozytorium.ur.edu.pl", "repozytorium.uw.edu.pl",
  "rock.pollub.pl",
  "rejestry.ezdrowie.gov.pl",
  // RODBuK keeps each university's datasets on its own host.
  "agh.rodbuk.pl", "pk.rodbuk.pl", "uj.rodbuk.pl",
  // Only a redirect: fetchSourceUrl checks the host it leads to.
  "doi.org",
]);

const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 5;

export function isDocumentHost(hostname: string): boolean {
  return DOCUMENT_HOSTS.has(hostname.replace(/^www\./, ""));
}

export function sourceUrl(value: string, isAllowedHost: (hostname: string) => boolean): URL {
  const url = new URL(value);
  const hasUserInfo = [url.username, url.password].some(Boolean);
  if (
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    hasUserInfo || url.port || !isAllowedHost(url.hostname)
  ) {
    throw new Error("Adres musi należeć do obsługiwanego źródła publicznego. Użyj identyfikatora rekordu lub adresu z katalogu źródeł.");
  }
  return url;
}

/** Validate every hop before issuing a read-only request to a source. */
export async function fetchSourceUrl(
  value: string,
  isAllowedHost: (hostname: string) => boolean,
  options: RequestInit,
): Promise<{ response: Response; url: string }> {
  let url = sourceUrl(value, isAllowedHost);
  for (let redirects = 0; ; redirects++) {
    const response = await fetch(url.href, { ...options, redirect: "manual" });
    const location = response.headers.get("location");
    if (!REDIRECT_STATUS.has(response.status) || !location) return { response, url: url.href };
    await response.body?.cancel();
    if (redirects >= MAX_REDIRECTS) throw new Error("Przekroczono limit przekierowań źródła.");
    const next = sourceUrl(new URL(location, url).href, isAllowedHost);
    if (url.protocol === "https:" && next.protocol !== "https:") {
      throw new Error("Źródło przekierowało połączenie HTTPS na niezabezpieczony adres.");
    }
    url = next;
  }
}
