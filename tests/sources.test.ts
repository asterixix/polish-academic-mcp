import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { toolsBySource } from "../src/cli.js";
import { SOURCE_GROUPS, SOURCES, parseSourceSelection } from "../src/sources.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const allIds = SOURCES.map((s) => s.id);

test("brak wyboru baz włącza wszystkie źródła", () => {
  assert.deepEqual(parseSourceSelection(undefined), { ids: allIds, unknown: [] });
  assert.deepEqual(parseSourceSelection("  "), { ids: allIds, unknown: [] });
});

test("grupy, pojedyncze bazy i wykluczenia", () => {
  assert.deepEqual(parseSourceSelection("prawo").ids, ["isap", "eli", "saos", "bs_sejm", "krs", "vat", "sejm", "dzienniki", "bzp", "ted", "bk", "eureka", "eurlex", "ceidg"]);
  assert.deepEqual(parseSourceSelection("isap, bn").ids, ["bn", "isap"]);
  assert.deepEqual(parseSourceSelection("normy;kultura -blz").ids, [
    "pkn",
    "wiedza",
    "wolnelektury",
    "ninateka",
    "gapla",
    "fototeka",
    "filmpolski",
    "fototekaslaska",
    "fn_repo",
    "nac",
    "pauart",
    "dokumenty_slaska",
    "jbc",
    "sbc",
    "bcuwr",
    "fbc",
    "pbm",
    "swa",
    "ank",
    "karta",
    "gwa",
    "plock_genea",
    "ekartoteka",
    "archiwum_powstania",
    "warszawa_ap",
    "zamosc_ap",
    "archiwa_jency",
    "archiwa_dziedzictwo",
    "straty",
    "agad",
    "postdiploma",
    "lublin_ap",
    "opole_ap",
    "piotrkow_ap",
    "polona",
    "mnk",
    "mnw",
    "imslp",
    "europeana",
    "nid",
  ]);
  assert.deepEqual(
    parseSourceSelection("-pbn").ids,
    allIds.filter((id) => id !== "pbn"),
  );
  assert.deepEqual(
    parseSourceSelection("all,!saos").ids,
    allIds.filter((id) => id !== "saos"),
  );
  assert.deepEqual(parseSourceSelection("FN-Repo").ids, ["fn_repo"]);
});

test("nieznane nazwy są zgłaszane, a nie przerywają działania", () => {
  assert.deepEqual(parseSourceSelection("prawo,foo"), {
    ids: ["isap", "eli", "saos", "bs_sejm", "krs", "vat", "sejm", "dzienniki", "bzp", "ted", "bk", "eureka", "eurlex", "ceidg"],
    unknown: ["foo"],
  });
  assert.deepEqual(parseSourceSelection("foo").ids, allIds);
});

test("katalog źródeł pokrywa wszystkie 218 narzędzi, a prefiksy nazw zgadzają się z id", () => {
  assert.equal(new Set(allIds).size, allIds.length, "zdublowane id źródła");
  for (const group of Object.keys(SOURCE_GROUPS)) {
    assert.ok(
      SOURCES.some((s) => s.group === group),
      `pusta grupa ${group}`,
    );
  }
  const bySource = toolsBySource();
  let total = 0;
  for (const id of allIds) {
    const tools = bySource.get(id) ?? [];
    assert.ok(tools.length > 0, `źródło ${id} nie rejestruje narzędzi`);
    for (const name of tools)
      assert.ok(name.startsWith(`${id}_`), `${name} nie ma prefiksu ${id}_`);
    total += tools.length;
  }
  assert.equal(total, 218);
});

test("--list-sources wypisuje grupy z liczbą narzędzi", () => {
  const result = spawnSync(process.execPath, [resolve(root, "dist/index.js"), "--list-sources"], {
    encoding: "utf8",
    input: "",
    timeout: 10_000,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  assert.match(result.stdout, /prawo — .*\(32 narzędzia\)/);
  assert.match(result.stdout, /normy — .*\(3 narzędzia\)/);
  assert.match(result.stdout, /Razem: 218 narzędzi\./);
});

test("serwer z --sources udostępnia tylko wybrane narzędzia, oznaczone jako tylko do odczytu", async () => {
  const client = new Client({ name: "sources-test", version: "1.0.0" }, { capabilities: {} });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["--import", "tsx", "src/index.ts", "--sources=prawo", "--mode=granular"],
    cwd: root,
    stderr: "pipe",
  });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name).sort(), [
      "bk_get_announcement",
      "bk_search",
      "bs_sejm_get_item",
      "bs_sejm_search",
      "bzp_get_notice",
      "bzp_search",
      "ceidg_get_company",
      "ceidg_search",
      "dzienniki_get_act",
      "dzienniki_search",
      "eli_get_act",
      "eli_search_acts",
      "eureka_get_document",
      "eureka_search",
      "eurlex_get_act",
      "eurlex_search",
      "isap_get_act",
      "isap_search_acts",
      "krs_get_organization",
      "saos_dump_common_courts",
      "saos_dump_enrichments",
      "saos_dump_judgments",
      "saos_dump_sc_chambers",
      "saos_dump_services",
      "saos_get_judgment",
      "saos_search_judgments",
      "sejm_get_record",
      "sejm_search",
      "ted_get_notice",
      "ted_search",
      "vat_check_account",
      "vat_get_entity",
    ]);
    for (const tool of tools) {
      assert.equal(tool.annotations?.readOnlyHint, true, `${tool.name} bez readOnlyHint`);
      assert.equal(tool.annotations?.openWorldHint, true, `${tool.name} bez openWorldHint`);
    }
    const instructions = client.getInstructions() ?? "";
    assert.match(instructions, /Włączone grupy: prawo/);
    assert.doesNotMatch(instructions, /pbn_/);
  } finally {
    await client.close();
  }
});
