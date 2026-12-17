import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync, deflateSync } from "node:zlib";
import { readTextCapped } from "../src/cache.js";
import { parseDocumentBuffer } from "../src/content-fetcher.js";
import { extractCompactHtml, stripTags } from "../src/extract.js";
import { cutSearchOutput } from "../src/router.js";
import { fetchSourceUrl } from "../src/source-url.js";

const N = 40_000; // about 200 KB of hostile markup

function fast<T>(label: string, work: () => T): T {
  const started = performance.now();
  const result = work();
  const ms = performance.now() - started;
  assert.ok(ms < 1000, `${label}: ${ms.toFixed(0)} ms`);
  return result;
}

test("hostile HTML is cleaned in linear time", () => {
  const pages: Record<string, string> = {
    comment: "<!--".repeat(N),
    script: "<script".repeat(N) + "</script>",
    anchorAttributes: '<a href="x" '.repeat(N) + "</a>",
    lessThan: "<".repeat(N * 5),
    anchorWithLessThan: '<a href="x">' + "<".repeat(N * 5) + "</a>",
    hiddenOpen: "<div hidden>".repeat(N / 2),
    entity: "&#".repeat(N * 2),
  };
  for (const [label, html] of Object.entries(pages)) fast(label, () => extractCompactHtml(html));
  fast("stripTags", () => stripTags("<".repeat(N * 5)));
});

test("hidden text is marked, not dropped", () => {
  const hidden = [
    '<div style="display:none">X</div>',
    '<div style="visibility: hidden">X</div>',
    '<span style="opacity:0">X</span>',
    '<span style="font-size:0">X</span>',
    '<div style="position:absolute;left:-9999px">X</div>',
    "<div hidden>X</div>",
  ];
  for (const html of hidden) {
    assert.match(extractCompactHtml(`<p>tekst</p>${html}`), /\[ukryte na stronie:[^\]]*X/, html);
  }
  assert.doesNotMatch(extractCompactHtml("<div hidden><p>tekst bez końca"), /ukryte/);
  assert.doesNotMatch(extractCompactHtml('<div data-style="display:none">X</div>'), /ukryte/);
});

test("invisible characters and broken entities", () => {
  assert.equal(extractCompactHtml("<p>a&#8203;b</p>").trim(), "ab");
  assert.equal(extractCompactHtml("<p>a\u{E0041}\u{E0042}b</p>").trim(), "ab");
  assert.match(extractCompactHtml("<p>serce ❤️</p>"), /❤️/);
  assert.match(extractCompactHtml("<p>a &#x110000; &#xD800; b</p>"), /&#x110000; &#xD800;/);
});

function pdf(...streams: Array<{ dict?: string; data: Buffer | string }>): Buffer {
  const parts: Buffer[] = [Buffer.from("%PDF-1.4\n")];
  streams.forEach(({ dict = "", data }, i) => {
    const body = Buffer.isBuffer(data) ? data : Buffer.from(data, "latin1");
    parts.push(Buffer.from(`${i + 1} 0 obj\n<< /Length ${body.length} ${dict}>>\nstream\n`), body, Buffer.from("\nendstream\nendobj\n"));
  });
  parts.push(Buffer.from("%%EOF\n"));
  return Buffer.concat(parts);
}

test("hostile PDF text streams are read in linear time", () => {
  const url = "https://example.org/a.pdf";
  fast("BT without ET", () => parseDocumentBuffer(pdf({ data: "ET " + "BT ".repeat(N * 2) }), url));
  fast("[ without ]", () => parseDocumentBuffer(pdf({ data: "BT " + "[ ".repeat(N * 2) + "ET" }), url));
  const text = parseDocumentBuffer(pdf({ data: "BT [(Ala) -200 (ma (kota))] TJ ET" }), url).text;
  assert.match(text, /Ala/);
  assert.match(text, /kota/);
});

function zip(entries: Record<string, Buffer | string>): Buffer {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(entries)) {
    const data = deflateRawSync(Buffer.isBuffer(content) ? content : Buffer.from(content));
    const nameBuf = Buffer.from(name);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(8, 8);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt16LE(nameBuf.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt16LE(nameBuf.length, 28);
    entry.writeUInt32LE(offset, 42);
    local.push(header, nameBuf, data);
    central.push(entry, nameBuf);
    offset += header.length + nameBuf.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}

const sheet = (rows: string) => `<worksheet><sheetData>${rows}</sheetData></worksheet>`;

test("hostile XLSX cells are read in linear time", () => {
  const url = "https://example.org/a.xlsx";
  const hostile = zip({ "xl/worksheets/sheet1.xml": sheet("<row>" + "<c ".repeat(N) + '<c t="inlineStr"><is><t>x</t></is></c></row>') });
  fast("<c without >", () => parseDocumentBuffer(hostile, url));
  const normal = zip({
    "xl/sharedStrings.xml": "<sst><si><t>Kraków</t></si></sst>",
    "xl/worksheets/sheet1.xml": sheet('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>42</v></c></row>'),
  });
  assert.match(parseDocumentBuffer(normal, url).text, /Kraków.*42/s);
});

test("decompression bombs are refused with the file address", () => {
  const zeros = Buffer.alloc(60_000_000);
  const bomb = { message: /ponad 50 MB.*https:\/\/example\.org\/bomb/s };
  assert.throws(() => parseDocumentBuffer(zip({ "xl/worksheets/sheet1.xml": zeros }), "https://example.org/bomb.xlsx"), bomb);
  assert.throws(() => parseDocumentBuffer(pdf({ dict: "/Filter /FlateDecode ", data: deflateSync(zeros) }), "https://example.org/bomb.pdf"), bomb);
  // Each stream is under the limit, together they are over it.
  const half = deflateSync(Buffer.alloc(30_000_000));
  const twoStreams = pdf({ dict: "/Filter /FlateDecode ", data: half }, { dict: "/Filter /FlateDecode ", data: half });
  assert.throws(() => parseDocumentBuffer(twoStreams, "https://example.org/bomb.pdf"), bomb);
});

test("oversized responses are an error, not half a document", async () => {
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      controller.enqueue(new Uint8Array(64 * 1024));
    },
  });
  await assert.rejects(readTextCapped(new Response(body), "https://example.org/big", 1_000_000), /ponad 1 MB.*example\.org\/big/);
  await assert.rejects(
    readTextCapped(new Response("x", { headers: { "content-length": "2000000" } }), "https://example.org/big", 1_000_000),
    /ponad 1 MB/,
  );
  assert.equal(await readTextCapped(new Response("małe"), "https://example.org/small", 1_000_000), "małe");
});

test("hosts that lead to private addresses are refused before connecting", async () => {
  const anyHost = () => true;
  for (const url of ["http://localhost/", "http://127.0.0.1/", "http://[::ffff:127.0.0.1]/", "http://[::1]/", "http://2130706433/"]) {
    await assert.rejects(fetchSourceUrl(url, anyHost, {}), /sieci prywatnej/, url);
  }
  await assert.rejects(fetchSourceUrl("http://nie-istnieje.invalid/", anyHost, {}));
});

test("JSON answers are cut by whole records", () => {
  const records = Array.from({ length: 50 }, (_, i) => ({ id: i, title: `Rekord ${i} `.repeat(10) }));
  const out = cutSearchOutput(JSON.stringify({ total: 50, results: records }), 3000, "Rada.");
  const [json, note] = out.split("\n--- ");
  const parsed = JSON.parse(json) as { total: number; results: unknown[] };
  assert.equal(parsed.total, 50);
  assert.ok(parsed.results.length > 0 && parsed.results.length < 50);
  assert.match(note, new RegExp(`Pokazano ${parsed.results.length} z 50 rekordów. Rada.`));
  assert.ok(out.length <= 3000);
  assert.match(cutSearchOutput("zwykły tekst ".repeat(500), 1000, "Rada."), /Przycięto: 1000 z/);
});
