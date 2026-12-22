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

// The Worker cannot reach private networks and pays a subrequest per DNS query,
// so only the local server checks addresses.
const IS_WORKER = typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
// A fetch replaced after start (a test stub) answers instead of the network.
const NATIVE_FETCH = globalThis.fetch;

// IANA special-purpose ranges. BlockList also matches IPv4 written as IPv6 (::ffff:127.0.0.1).
const NON_PUBLIC_RANGES: Array<[string, number, "ipv4" | "ipv6"]> = [
  ["0.0.0.0", 8, "ipv4"], ["10.0.0.0", 8, "ipv4"], ["100.64.0.0", 10, "ipv4"], ["127.0.0.0", 8, "ipv4"],
  ["169.254.0.0", 16, "ipv4"], ["172.16.0.0", 12, "ipv4"], ["192.0.0.0", 24, "ipv4"], ["192.0.2.0", 24, "ipv4"],
  ["192.88.99.0", 24, "ipv4"], ["192.168.0.0", 16, "ipv4"], ["198.18.0.0", 15, "ipv4"],
  ["198.51.100.0", 24, "ipv4"], ["203.0.113.0", 24, "ipv4"], ["224.0.0.0", 3, "ipv4"],
  ["::", 127, "ipv6"], ["fc00::", 7, "ipv6"], ["fe80::", 10, "ipv6"], ["64:ff9b::", 96, "ipv6"],
  ["2002::", 16, "ipv6"], ["2001::", 32, "ipv6"],
];

type Lookup = NonNullable<import("node:http").RequestOptions["lookup"]>;
let addressCheck: Promise<{ lookup: Lookup; refuseLiteral: (hostname: string) => void }> | undefined;

const privateAddressError = (hostname: string, address: string) =>
  Object.assign(new Error(`Adres źródła ${hostname} prowadzi do sieci prywatnej (${address}); nie łączę się.`), {
    code: "EPRIVATEADDRESS",
  });

/**
 * DNS lookup that refuses a name if any of its addresses is not public. The
 * request connects to the address checked here, so a second DNS answer cannot
 * swap it (DNS rebinding), and a lookup error is a refusal. Node connects to an
 * IP written in the URL without a lookup, so `refuseLiteral` checks that case.
 */
function publicAddressCheck(): Promise<{ lookup: Lookup; refuseLiteral: (hostname: string) => void }> {
  addressCheck ??= Promise.all([import("node:dns"), import("node:net")]).then(([dns, net]) => {
    const blockList = new net.BlockList();
    for (const [address, prefix, family] of NON_PUBLIC_RANGES) blockList.addSubnet(address, prefix, family);
    const isBlocked = (address: string, family: number) => blockList.check(address, family === 6 ? "ipv6" : "ipv4");
    const lookup = ((hostname, options, callback) => {
      dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
        if (error) return callback(error, "", 0);
        const blocked = addresses.find((a) => isBlocked(a.address, a.family));
        if (blocked) return callback(privateAddressError(hostname, blocked.address), "", 0);
        if (options.all) return (callback as (e: null, a: typeof addresses) => void)(null, addresses);
        callback(null, addresses[0].address, addresses[0].family);
      });
    }) as Lookup;
    const refuseLiteral = (hostname: string) => {
      const address = hostname.replace(/^\[|\]$/g, "");
      const family = net.isIP(address);
      if (family && isBlocked(address, family)) throw privateAddressError(hostname, address);
    };
    return { lookup, refuseLiteral };
  });
  return addressCheck;
}

/** A read-only request through node:http(s) that connects only to public addresses. */
async function fetchPublicAddress(url: URL, options: RequestInit): Promise<Response> {
  const [{ lookup, refuseLiteral }, http, https, { pipeline, Readable }, zlib] = await Promise.all([
    publicAddressCheck(), import("node:http"), import("node:https"), import("node:stream"), import("node:zlib"),
  ]);
  refuseLiteral(url.hostname);
  const headers: Record<string, string> = {};
  new Headers(options.headers).forEach((value, key) => {
    headers[key] = value;
  });
  let body: string | undefined;
  if (options.body instanceof URLSearchParams) {
    body = options.body.toString();
    headers["content-type"] ??= "application/x-www-form-urlencoded;charset=UTF-8";
  } else if (typeof options.body === "string") {
    body = options.body;
  } else if (options.body != null) {
    throw new Error("Nieobsługiwany typ treści zapytania.");
  }
  const method = options.method ?? "GET";
  return new Promise((resolve, reject) => {
    const request = (url.protocol === "https:" ? https : http).request(
      url,
      { method, headers: { "accept-encoding": "gzip", ...headers }, lookup, signal: options.signal ?? undefined },
      (res) => {
        // An exception in this callback would leave the caller waiting: Response refuses statuses outside 200-599.
        try {
          const encoding = res.headers["content-encoding"]?.toLowerCase() ?? "";
          // Some servers send br or deflate without being asked; the flush options accept an empty or cut body, as fetch does.
          const decoder = ["gzip", "x-gzip", "deflate"].includes(encoding)
            ? zlib.createUnzip({ finishFlush: zlib.constants.Z_SYNC_FLUSH })
            : encoding === "br"
              ? zlib.createBrotliDecompress({ finishFlush: zlib.constants.BROTLI_OPERATION_FLUSH })
              : null;
          const responseHeaders = new Headers();
          for (const [key, value] of Object.entries(res.headers)) {
            if (value === undefined || (decoder && (key === "content-encoding" || key === "content-length"))) continue;
            for (const item of Array.isArray(value) ? value : [value]) responseHeaders.append(key, item);
          }
          const status = res.statusCode ?? 502;
          const init = { status, statusText: res.statusMessage, headers: responseHeaders };
          if (method === "HEAD" || [204, 205, 304].includes(status)) {
            res.resume();
            return resolve(new Response(null, init));
          }
          // pipeline closes the socket when the reader stops early; its error also reaches the returned stream.
          const stream = decoder ? pipeline(res, decoder, () => {}) : res;
          resolve(new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, init));
        } catch (error) {
          res.destroy();
          reject(error);
        }
      },
    );
    // node:http reports a timeout as AbortError, which cachedFetch would retry.
    request.on("error", (error) => reject(options.signal?.aborted ? options.signal.reason : error));
    request.end(body);
  });
}

/** Validate every hop before issuing a read-only request to a source. */
export async function fetchSourceUrl(
  value: string,
  isAllowedHost: (hostname: string) => boolean,
  options: RequestInit,
): Promise<{ response: Response; url: string }> {
  let url = sourceUrl(value, isAllowedHost);
  for (let redirects = 0; ; redirects++) {
    const response = IS_WORKER || globalThis.fetch !== NATIVE_FETCH
      ? await fetch(url.href, { ...options, redirect: "manual" })
      : await fetchPublicAddress(url, options);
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
