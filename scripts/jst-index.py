"""Builds src/jst-index.ts: every local government unit (JST) with its BIP address,
BIP platform, website and SMUP id, plus the hosts of the national BIP register.

The maintainer runs it once per release; it is not part of the npm package.

    pip install xlrd
    python scripts/jst-index.py --work D:/pamcp-jst

Sources: the MSWiA JST address book (dane.gov.pl dataset 28544, CC0, XLS only),
the BIP register export (aplikacje.gov.pl) and the SMUP unit tree. Downloads,
fetched home pages and fetch results are kept in --work, so a rerun fetches only
what is missing or failed on the network; --refresh fetches everything again.
Contact data of the address book and the register (e-mails, phones, names of BIP
editors) never reaches the output.
"""

import argparse
import concurrent.futures
import datetime
import html
import ipaddress
import json
import os
import re
import socket
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import zipfile

JST_DATASET = "https://api.dane.gov.pl/1.4/datasets/28544/resources?per_page=20&sort=-created"
REGISTER_URL = "https://aplikacje.gov.pl/app/bip-back/export/subjects/published"
SMUP_URL = "https://smup.gov.pl/api/v1/IZ/GetDrzewoKtsTeryt/TERYT"
HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; pamcp-jst-index)", "Accept": "text/html,*/*", "Accept-Language": "pl"}
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src", "jst-index.ts")

# First match wins. The searchable platforms are listed in src/tools/bip.ts.
PLATFORMS = [
    ("madkom", r'app-conf\.js|MadkomConfiguration|<a id="calc" href="/e,kalkulator\.html"'),
    ("lubelskie", r'form_szukaj[\s\S]{0,400}name="search_form"'),
    ("logonet", r"/layouts/_sources/|/layouts/bip_rwd"),
    ("bipnet", r"/_next/static[\s\S]*bip\.net\.pl|bip\.net\.pl[\s\S]*/_next/static"),
    ("intermedia", r"fpack\[fraza\]|lib/advajax\.js"),
    ("extranet", r'content="bip\.net v'),
    ("netkoncept", r"wyniki-wyszukiwania\.html"),
    ("finn", r'name="searchText"'),
    ("2clickportal", r"2clickportal|search_mobile"),
    ("ssdip", r"/search/articlesr|/js/print_button"),
    ("govpl", r"/scripts/govpl\.js"),
    ("sam3", r"comn-wyszukiwarka|search_comn_"),
    ("ezeto", r"proTheme2|searchSiteInCatalog"),
    ("wcag", r"/szablon/wcag"),
    ("smartsite", r"SmartSite|bit-show-componenet"),
    ("wordpress", r"wp-content"),
    ("joomla", r"Joomla!|/media/system/js|/media/jui"),
    ("drupal", r"Drupal \d|/sites/default/files"),
]

# Office names in the register: the unit's own office, not its schools or companies.
NOT_OFFICE = re.compile(r"urz[aą]d pracy|szko|przedszk|bibliot|ośrod|centrum|zakład|zespół|dom |żłob|przychod|spółk|sp\. z|muzeum|związ|straż|poradni|inspekt|zarząd dróg|dróg|rada |pomocy|kultur|sport|basen|stacja|komend|geodez", re.I)
GMINA_OFFICE = re.compile(r"^(urz[aą]d\s+(gmin|miast|miejsk|m\.|dzieln|gm)|gmina|miasto|miasta i gmina|burmistrz|wójt|prezydent m|dzielnica)", re.I)
POWIAT_OFFICE = re.compile(r"^(starostwo|powiat\b|zarząd powiatu)", re.I)
REGION_OFFICE = re.compile(r"marszałk|^województwo|^samorząd woj", re.I)


def log(*parts):
    print(*parts, file=sys.stderr, flush=True)


def download(url, path):
    if not os.path.exists(path):
        log("pobieram", url)
        with urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=300) as response:
            data = response.read()
        with open(path, "wb") as f:
            f.write(data)
    return path


def load_jst(path):
    import xlrd  # pip install xlrd; only this step reads XLS

    sheet = xlrd.open_workbook(path).sheet_by_index(0)
    header = [str(h).strip() for h in sheet.row_values(0)]
    rows = []
    for i in range(1, sheet.nrows):
        row = dict(zip(header, sheet.row_values(i)))
        code = row.get("Kod_TERYT")
        if code in ("", None):
            continue
        teryt = str(int(code)) if isinstance(code, float) else str(code).strip()
        rows.append({
            "teryt": teryt.zfill(7),
            "name": str(row["nazwa_samorządu"]).strip(),
            "typ": str(row["typ_JST"]).strip(),
            "www": str(row["adres www jednostki"]).strip(),
        })
    return rows


def load_register(path):
    with zipfile.ZipFile(path) as z:
        root = ET.fromstring(z.read(z.namelist()[0]))
    text = lambda element, key: (element.findtext(key) or "").strip()
    return [{"name": text(r, "name"), "url": text(r, "url"), "teryt": text(r, "communeTercCode/code")} for r in root]


def match_offices(jst, register):
    by_gmina = {}
    for r in register:
        by_gmina.setdefault(r["teryt"][:6], []).append(r)
    for unit in jst:
        t, typ = unit["teryt"], unit["typ"]
        if typ == "P":
            found = [r for r in register if r["teryt"][:4] == t[:4] and POWIAT_OFFICE.search(r["name"])]
        elif typ == "W":
            found = [r for r in register if r["teryt"][:2] == t[:2] and REGION_OFFICE.search(r["name"])]
        else:
            found = [r for r in by_gmina.get(t[:6], []) if GMINA_OFFICE.search(r["name"])]
        found = [r for r in found if r["url"] and not NOT_OFFICE.search(r["name"])]
        found.sort(key=lambda r: (not r["name"].lower().startswith(("urząd", "starostwo")), len(r["name"])))
        unit["register_bip"] = found[0]["url"] if found else ""


def as_url(value):
    value = value.strip()
    return value if re.match(r"^https?://", value, re.I) else "http://" + value.lstrip("/") if value else ""


_host_lock = threading.Lock()
_host_next = {}


def polite(host):
    """At most one request per host every 1.5 s."""
    with _host_lock:
        now = time.monotonic()
        at = max(now, _host_next.get(host, 0))
        _host_next[host] = at + 1.5
    if at > now:
        time.sleep(at - now)


def fetch(url):
    try:
        host = urllib.parse.urlsplit(url).hostname
    except ValueError:
        return {"error": "bad url"}
    if not host:
        return {"error": "bad url"}
    error = "?"
    attempts = [url] + ([url.replace("http:", "https:", 1)] if url.startswith("http:") else [])
    for attempt in attempts:
        polite(host)
        try:
            with urllib.request.urlopen(urllib.request.Request(attempt, headers=HEADERS), timeout=20) as response:
                body = response.read(600_000)
                charset = response.headers.get_content_charset() or (re.search(rb'charset=["\']?([\w-]+)', body[:3000]) or [b"", b"utf-8"])[1].decode()
                try:
                    text = body.decode(charset, errors="replace")
                except LookupError:
                    text = body.decode("utf-8", errors="replace")
                return {"status": response.status, "url": response.geturl(), "text": text}
        except urllib.error.HTTPError as e:
            return {"status": e.code, "url": e.geturl()}
        except Exception as e:  # network, TLS, timeout: try https once, then record the reason
            error = type(getattr(e, "reason", e)).__name__
    return {"error": error}


def bip_link(page, base):
    """The most BIP-like link on a unit's website."""
    best = None
    for attrs, label in re.findall(r"<a\b([^>]*)>([\s\S]*?)</a>", page, re.I):
        href = re.search(r"""href\s*=\s*["']?([^"'\s>]+)""", attrs, re.I)
        if not href or re.match(r"^(#|mailto|javascript|tel)", href.group(1), re.I):
            continue
        try:
            u = urllib.parse.urlsplit(urllib.parse.urljoin(base, html.unescape(href.group(1))))
        except ValueError:
            continue
        if u.scheme not in ("http", "https") or not u.hostname:
            continue
        score = 0
        if "bip" in u.hostname or "biuletyn" in u.hostname:
            score += 3
        if re.search(r"/bip\b", u.path, re.I):
            score += 1
        if re.search(r"biuletyn informacji publicznej|\bbip\b", attrs + label, re.I):
            score += 2
        if re.fullmatch(r"(www\.)?bip\.gov\.pl", u.hostname) or "gov.pl/web/bip" in u.geturl():
            score -= 5
        if re.search(r"\.(pdf|docx?|png|jpg|svg)$", u.path, re.I):
            score -= 4
        if score > 0 and (best is None or (score, -len(u.path)) > best[0]):
            best = ((score, -len(u.path)), u.geturl())
    return best[1] if best else ""


def survey(unit, pages):
    """Finds and reads the unit's BIP home page; the page is kept for the platform check."""
    record = {"teryt": unit["teryt"], "bip": unit["register_bip"], "bipFrom": "rejestr" if unit["register_bip"] else ""}
    if not record["bip"] and unit["www"]:
        page = fetch(as_url(unit["www"]))
        record.update(wwwStatus=page.get("status", page.get("error")), wwwUrl=page.get("url", ""))
        if "text" in page:
            record["wp"] = bool(re.search(r"wp-content|wp-json", page["text"]))
            record["bip"] = bip_link(page["text"], page["url"])
            record["bipFrom"] = "www"
    if record["bip"]:
        page = fetch(as_url(record["bip"]))
        record.update(bipStatus=page.get("status", page.get("error")), bipUrl=page.get("url", ""))
        if "text" in page:
            with open(os.path.join(pages, unit["teryt"] + ".html"), "w", encoding="utf-8") as f:
                f.write(page["text"])
    return record


def platform(record, pages):
    path = os.path.join(pages, record["teryt"] + ".html")
    if record.get("bipStatus") != 200 or not os.path.exists(path):
        return ""
    with open(path, encoding="utf-8", errors="replace") as f:
        text = f.read()
    return next((name for name, pattern in PLATFORMS if re.search(pattern, text, re.I)), "")


def clean_url(url):
    """The address with a scheme and without the root dot some editors type ("gmina.pl.")."""
    u = urllib.parse.urlsplit(as_url(url))
    return urllib.parse.urlunsplit(u._replace(netloc=u.netloc.rstrip(".")))


def hostname(url):
    try:
        u = urllib.parse.urlsplit(as_url(url))
        # A port or user part ("http://bip@gmina.pl", a mistyped e-mail) is not a site address.
        if u.port or u.username or u.password:
            return ""
        host = (u.hostname or "").rstrip(".").lower()
    except ValueError:
        return ""
    try:
        ipaddress.ip_address(host)
        return ""
    except ValueError:
        pass
    try:
        host = host.encode("idna").decode("ascii")
    except UnicodeError:
        return ""
    return re.sub(r"^www\.", "", host) if "." in host else ""


# Anyone can publish on these, so a page there is not a BIP page even if the register links to one.
GENERAL_SITES = {"facebook.com", "sites.google.com", "onet.pl"}

# "No such name" and "no address record"; anything else (timeouts, a busy resolver) proves nothing.
NOT_FOUND = {getattr(socket, "EAI_NONAME", -2), getattr(socket, "EAI_NODATA", -5), 11001, 11004}


def resolves_publicly(host):
    """True or False; None when the resolver failed and the host should be asked again."""
    try:
        addresses = {info[4][0] for info in socket.getaddrinfo(host, 443, proto=socket.IPPROTO_TCP)}
    except socket.gaierror as e:
        return False if e.errno in NOT_FOUND else None
    except OSError:
        return None
    return bool(addresses) and all(ipaddress.ip_address(a.split("%")[0]).is_global for a in addresses)


def check_dns(hosts):
    """Hosts that exist and point only to public addresses. A host is dropped only when a second,
    slower pass agrees: a busy resolver on Windows can answer "no such host" for a live name."""
    verdict = {}
    for workers in (16, 4):
        todo = sorted(h for h in hosts if verdict.get(h) is not True)
        with concurrent.futures.ThreadPoolExecutor(workers) as pool:
            verdict.update(zip(todo, pool.map(resolves_publicly, todo)))
    undecided = sum(1 for v in verdict.values() if v is None)
    if undecided:
        log("bez odpowiedzi resolvera, zostają:", undecided)
    return {h for h, ok in verdict.items() if ok is not False}


def emit(rows, register_hosts, sources_date, address_book_date):
    lines = [
        f"// Wygenerowano przez scripts/jst-index.py ({sources_date}). Nie edytuj ręcznie.",
        f"// Źródła: baza teleadresowa JST z {address_book_date} (MSWiA, dane.gov.pl, zbiór 28544, CC0), eksport rejestru BIP",
        "// (aplikacje.gov.pl) i drzewo jednostek SMUP. Bez e-maili, telefonów i nazwisk redaktorów.",
        "",
        "/** [TERYT, nazwa, typ, adres BIP, platforma BIP, strona www, 1 gdy strona www stoi na WordPressie, identyfikator SMUP albo 0] */",
        "export type JstRow = readonly [string, string, string, string, string, string, 0 | 1, number];",
        "",
        f'export const JST_INDEX_DATE = "{sources_date}";',
        "",
        "export const JST: readonly JstRow[] = [",
    ]
    lines += [json.dumps(row, ensure_ascii=False) + "," for row in rows]
    lines += [
        "];",
        "",
        "/** Hosty stron BIP z krajowego rejestru (szkoły, instytucje, spółki), bez „www.”. */",
        "export const BIP_REGISTER_HOSTS: ReadonlySet<string> = new Set(",
        "  `",
    ]
    hosts = sorted(register_hosts)
    lines += [" ".join(hosts[i:i + 8]) for i in range(0, len(hosts), 8)]
    lines += ["`.trim().split(/\\s+/),", ");", ""]
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(lines))


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--work", required=True, help="folder for downloads, home pages and fetch results")
    parser.add_argument("--refresh", action="store_true", help="fetch every home page again")
    parser.add_argument("--workers", type=int, default=30)
    args = parser.parse_args()
    pages = os.path.join(args.work, "pages")
    os.makedirs(pages, exist_ok=True)

    resources = json.load(urllib.request.urlopen(urllib.request.Request(JST_DATASET, headers=HEADERS), timeout=60))["data"]
    xls = next(r["attributes"] for r in resources if r["attributes"].get("format") == "xls")
    jst = load_jst(download(xls["download_url"], os.path.join(args.work, "jst-" + xls["data_date"] + ".xls")))
    register = load_register(download(REGISTER_URL, os.path.join(args.work, "bip-register.zip")))
    smup = {u["teryt_symbol"]: u["id_teryt"] for u in json.load(open(download(SMUP_URL, os.path.join(args.work, "smup-tree.json")), encoding="utf-8"))}
    log("JST", len(jst), "rejestr", len(register), "SMUP", len(smup))
    match_offices(jst, register)

    census_path = os.path.join(args.work, "census.json")
    census = {} if args.refresh or not os.path.exists(census_path) else {r["teryt"]: r for r in json.load(open(census_path, encoding="utf-8"))}
    # Network errors and a changed register entry are fetched again; HTTP answers are kept.
    todo = [u for u in jst if u["teryt"] not in census
            or (u["register_bip"] and census[u["teryt"]].get("bip") != u["register_bip"])
            or isinstance(census[u["teryt"]].get("bipStatus", census[u["teryt"]].get("wwwStatus", 0)), str)]
    log("do pobrania", len(todo))
    with concurrent.futures.ThreadPoolExecutor(args.workers) as pool:
        for done, record in enumerate(pool.map(lambda u: survey(u, pages), todo), 1):
            census[record["teryt"]] = record
            if done % 200 == 0:
                log(done, datetime.datetime.now().isoformat(timespec="seconds"))
                json.dump(list(census.values()), open(census_path, "w", encoding="utf-8"), ensure_ascii=False)
    json.dump(list(census.values()), open(census_path, "w", encoding="utf-8"), ensure_ascii=False)

    rows, hosts = [], set()
    for unit in jst:
        record = census[unit["teryt"]]
        ok = record.get("bipStatus") == 200
        bip = record.get("bipUrl") if ok else record.get("bip", "")
        www = record.get("wwwUrl") if record.get("wwwStatus") == 200 else as_url(unit["www"])
        bip, www = (u if hostname(u) else "" for u in (bip or "", www or ""))
        hosts.update(h for h in (hostname(bip), hostname(record.get("bip", "")), hostname(www)) if h)
        rows.append([unit["teryt"], unit["name"], unit["typ"], bip, platform(record, pages), www, int(bool(record.get("wp"))), smup.get(unit["teryt"], 0)])
    register_hosts = {h for h in (hostname(r["url"]) for r in register) if h}
    log("sprawdzam DNS", len(hosts | register_hosts), "hostów")
    alive = check_dns(hosts | register_hosts)
    dead = (hosts | register_hosts) - alive
    log("bez DNS albo z adresem niepublicznym:", len(dead))
    alive -= GENERAL_SITES
    for row in rows:  # an address whose domain lapsed could be registered by anyone
        row[3], row[5] = (clean_url(u) if hostname(u) in alive else "" for u in (row[3], row[5]))
        if not row[3]:
            row[4] = ""
    extra = (register_hosts & alive) - {hostname(r[3]) for r in rows} - {hostname(r[5]) for r in rows}
    emit(rows, extra, datetime.date.today().isoformat(), xls["data_date"])
    log("zapisano", OUT, len(rows), "jednostek,", len(extra), "hostów rejestru spoza spisu")


if __name__ == "__main__":
    main()
