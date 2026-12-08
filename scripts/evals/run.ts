// Evals routera: model dostaje narzędzia serwera i pytanie, skrypt sprawdza odpowiedź wyrażeniem regularnym.
// Uruchamiane ręcznie (kosztuje) przed wydaniem i po zmianie opisów; nie w CI. Klucz: ANTHROPIC_API_KEY.
//
//   npm install --prefix scripts/evals               raz
//   npm run build
//   node --import tsx scripts/evals/run.ts --verify   bez modelu: czy pytania nadal mają odpowiedź
//   node --import tsx scripts/evals/run.ts            próba: 5 pytań × 1 powtórzenie × 3 modele
//   node --import tsx scripts/evals/run.ts --full     całość: wszystkie pytania × 5 × 3 modele
// Opcje: --models haiku,sonnet,opus --reps N --tasks id,id --server "npx -y polish-academic-mcp@1.4.1"
// ANTHROPIC_BASE_URL i ANTHROPIC_AUTH_TOKEN są pomijane (lokalne proxy mierzyłoby inny model); inny adres: --api-url.
import Anthropic from "@anthropic-ai/sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

interface Task {
  id: string;
  question: string;
  answer: string[]; // wszystkie muszą pasować
  sources: string[]; // wystarczy jedno; puste = pytanie bez narzędzia
  reference?: { name: string; arguments: Record<string, unknown> };
}

type Status = "ok" | "refusal" | "truncated" | "turn_limit" | "timeout" | "error";

interface Run {
  model: string;
  task: string;
  rep: number;
  status: Status; // "error" = awaria API, nie liczy się do skuteczności
  correct: boolean;
  rightSource: boolean;
  calls: number;
  toolErrors: number;
  resultBytes: number;
  ms: number;
  inputTokens: number;
  outputTokens: number;
  usd: number;
  answer: string;
}

// USD za milion tokenów (wejście, odczyt z cache, wyjście); zapis do cache = 1,25 × wejście.
const MODELS = {
  haiku: { id: "claude-haiku-5-5", input: 0.1, cacheRead: 0.01, output: 0.5 },
  sonnet: { id: "claude-sonnet-5-5", input: 2, cacheRead: 0.1, output: 10 },
  opus: { id: "claude-opus-5-5", input: 4, cacheRead: 0.2, output: 20 },
};
type ModelName = keyof typeof MODELS;

const MAX_TURNS = 10;
const RUN_TIMEOUT_MS = 180_000;
const here = dirname(fileURLToPath(import.meta.url));

const { values: flags } = parseArgs({
  options: {
    verify: { type: "boolean" },
    full: { type: "boolean" },
    models: { type: "string", default: "haiku,sonnet,opus" },
    reps: { type: "string" },
    tasks: { type: "string" },
    server: { type: "string" },
    "api-url": { type: "string", default: "https://api.anthropic.com" },
  },
});

function matches(patterns: string[], text: string): boolean {
  const clean = text.replace(/[*`\\]/g, "").replace(/\s+/g, " ");
  return patterns.every((pattern) => new RegExp(pattern, "iu").test(clean));
}

function touches(source: string, args: Record<string, unknown>, result: string): boolean {
  return (
    (Array.isArray(args.sources) && args.sources.includes(source)) ||
    args.source === source ||
    String(args.id ?? "").startsWith(`${source}:`) ||
    String(args.operation ?? "").startsWith(`${source}_`) ||
    result.includes(`=== [${source}] (`)
  );
}

async function callTool(mcp: Client, name: string, args: Record<string, unknown>) {
  try {
    const result = await mcp.callTool({ name, arguments: args }, undefined, { timeout: 60_000 });
    const content = result.content as Array<{ text?: string }>;
    return { text: content.map((c) => c.text ?? "").join("\n"), isError: result.isError === true };
  } catch (error) {
    return { text: String(error), isError: true };
  }
}

async function verify(mcp: Client, tasks: Task[]): Promise<void> {
  let failed = 0;
  for (const task of tasks) {
    const problems: string[] = [];
    if (task.answer.some((p) => matches([p], "") || matches([p], task.question))) {
      problems.push("wzorzec pasuje do pustej odpowiedzi albo do pytania");
    }
    if (task.reference) {
      const { name, arguments: args } = task.reference;
      const { text, isError } = await callTool(mcp, name, args);
      if (isError) problems.push(`błąd narzędzia: ${text.slice(0, 200)}`);
      else if (!matches(task.answer, text)) problems.push("wynik wzorcowy nie zawiera odpowiedzi");
      if (!task.sources.some((s) => touches(s, args, text)))
        problems.push("źródło nierozpoznane w wywołaniu");
    }
    if (problems.length > 0) failed++;
    console.log(`${problems.length ? "BŁĄD" : "ok  "} ${task.id} ${problems.join("; ")}`);
  }
  console.log(`\n${tasks.length - failed}/${tasks.length} pytań sprawdzonych bez błędu`);
  if (failed > 0) process.exitCode = 1;
}

async function runTask(
  api: Anthropic,
  mcp: Client,
  tools: Anthropic.Tool[],
  model: ModelName,
  task: Task,
  rep: number,
  log: string[],
): Promise<Run> {
  const price = MODELS[model];
  const run: Run = {
    model,
    task: task.id,
    rep,
    status: "turn_limit",
    correct: false,
    rightSource: false,
    calls: 0,
    toolErrors: 0,
    resultBytes: 0,
    ms: 0,
    inputTokens: 0,
    outputTokens: 0,
    usd: 0,
    answer: "",
  };
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: task.question }];
  const signal = AbortSignal.timeout(RUN_TIMEOUT_MS);
  const started = Date.now();
  log.push(`# ${model} · ${task.id} · ${rep}`, "", task.question);
  try {
    for (let turn = 0; turn < MAX_TURNS; turn++) {
      // Bez fallbacków na inny model: wynik ma mówić o tym modelu, odmowa jest osobnym statusem.
      const response = await api.messages.create(
        {
          model: price.id,
          max_tokens: 16_000,
          system: mcp.getInstructions(),
          tools,
          messages,
          output_config: { effort: "medium" },
          cache_control: { type: "ephemeral" },
        },
        { signal },
      );
      const usage = response.usage;
      const written = usage.cache_creation_input_tokens ?? 0;
      const read = usage.cache_read_input_tokens ?? 0;
      run.inputTokens += usage.input_tokens + written + read;
      run.outputTokens += usage.output_tokens;
      run.usd +=
        ((usage.input_tokens + written * 1.25) * price.input +
          read * price.cacheRead +
          usage.output_tokens * price.output) /
        1e6;

      if (response.stop_reason === "refusal") {
        run.status = "refusal";
        break;
      }
      if (response.stop_reason === "max_tokens") {
        run.status = "truncated";
        break;
      }
      messages.push({ role: "assistant", content: response.content });
      const uses = response.content.filter(
        (b): b is Anthropic.ToolUseBlock => b.type === "tool_use",
      );
      if (uses.length === 0) {
        run.status = "ok";
        run.answer = response.content.map((b) => (b.type === "text" ? b.text : "")).join("");
        break;
      }
      const results = await Promise.all(
        uses.map(async (use): Promise<Anthropic.ToolResultBlockParam> => {
          const args = use.input as Record<string, unknown>;
          const { text, isError } = await callTool(mcp, use.name, args);
          run.calls++;
          if (isError) run.toolErrors++;
          run.resultBytes += Buffer.byteLength(text);
          // Adres dokumentu z właściwej bazy też się liczy, jeśli przyniósł odpowiedź.
          if (task.sources.some((s) => touches(s, args, text)) || (args.url && !isError && matches(task.answer, text)))
            run.rightSource = true;
          log.push("", `## ${use.name} ${JSON.stringify(args)}${isError ? " BŁĄD" : ""}`, "", text);
          return { type: "tool_result", tool_use_id: use.id, content: text, is_error: isError };
        }),
      );
      messages.push({ role: "user", content: results });
    }
  } catch (error) {
    // Zły klucz albo złe żądanie powtórzy się w każdym przebiegu: przerwij całość.
    const code = error instanceof Anthropic.APIError ? error.status : undefined;
    if (code && code < 500 && code !== 429) throw error;
    run.status = signal.aborted ? "timeout" : "error";
    run.answer = String(error);
  }
  if (task.sources.length === 0) run.rightSource = run.status === "ok" && run.calls === 0;
  run.ms = Date.now() - started;
  run.correct = run.status === "ok" && matches(task.answer, run.answer);
  log.push("", `## odpowiedź (${run.status}, ${run.correct ? "dobra" : "zła"})`, "", run.answer);
  return run;
}

function summarize(runs: Run[], models: ModelName[], reps: number) {
  return models.map((model) => {
    const all = runs.filter((r) => r.model === model);
    const valid = all.filter((r) => r.status !== "error");
    const mean = (pick: (r: Run) => number) =>
      valid.reduce((sum, r) => sum + pick(r), 0) / (valid.length || 1);
    const percent = (rows: Run[]) =>
      Math.round((100 * rows.filter((r) => r.correct).length) / (rows.length || 1));
    return {
      model,
      runs: valid.length,
      "dobre %": percent(valid),
      "dobre % wg powtórzeń": Array.from({ length: reps }, (_, i) =>
        percent(valid.filter((r) => r.rep === i + 1)),
      ).join(" "),
      "źródło %": Math.round(100 * mean((r) => Number(r.rightSource))),
      wywołań: Number(mean((r) => r.calls).toFixed(2)),
      "KB wyników": Number((mean((r) => r.resultBytes) / 1024).toFixed(1)),
      s: Number((mean((r) => r.ms) / 1000).toFixed(1)),
      USD: Number(all.reduce((sum, r) => sum + r.usd, 0).toFixed(3)),
      "odmowy/ucięte/limit/awarie": ["refusal", "truncated", "turn_limit|timeout", "error"]
        .map((s) => all.filter((r) => s.split("|").includes(r.status)).length)
        .join("/"),
    };
  });
}

async function main(): Promise<void> {
  const all = JSON.parse(readFileSync(join(here, "tasks.json"), "utf8")) as Task[];
  const wanted = flags.tasks?.split(",");
  const tasks = wanted
    ? all.filter((t) => wanted.includes(t.id))
    : flags.full || flags.verify
      ? all
      : all.slice(0, 5);
  const models = flags.models.split(",") as ModelName[];
  const reps = Number(flags.reps ?? (flags.full ? 5 : 1));
  if (tasks.length === 0 || models.some((m) => !(m in MODELS)) || !(reps >= 1)) {
    throw new Error("Złe --tasks, --models albo --reps");
  }

  const [command, ...args] = flags.server?.split(" ") ?? [
    process.execPath,
    join(here, "../../dist/index.js"),
  ];
  const mcp = new Client({ name: "evals", version: "1.0.0" });
  // Transport nie przekazuje serwerowi całego środowiska, więc klucz API zostaje w tym procesie.
  await mcp.connect(
    new StdioClientTransport({ command, args: [...args, "--mode=router"], stderr: "ignore" }),
  );
  if (flags.verify) {
    await verify(mcp, tasks);
    await mcp.close();
    return;
  }

  const api = new Anthropic({ baseURL: flags["api-url"], authToken: null });
  // Darmowe: zły adres, klucz albo brak dostępu do modelu wychodzi tu, a nie w każdym przebiegu.
  for (const model of models) await api.models.retrieve(MODELS[model].id);
  const tools: Anthropic.Tool[] = (await mcp.listTools()).tools.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.inputSchema as Anthropic.Tool.InputSchema,
  }));
  const stamp = new Date().toISOString().slice(0, 19).replaceAll(":", "-");
  const dir = join(here, "results", stamp);
  mkdirSync(dir, { recursive: true });
  const meta = {
    server: flags.server ?? "dist",
    version: mcp.getServerVersion()?.version,
    models,
    reps,
    tasks: tasks.map((t) => t.id),
  };
  const runs: Run[] = [];

  // shortcut: jeden serwer dla wszystkich przebiegów (jego cache skraca czas kolejnych); osobny serwer, gdy czas ma być porównywalny.
  await Promise.all(
    models.map(async (model) => {
      for (let rep = 1; rep <= reps; rep++) {
        for (const task of tasks) {
          const log: string[] = [];
          const run = await runTask(api, mcp, tools, model, task, rep, log);
          runs.push(run);
          writeFileSync(join(dir, `${model}-${task.id}-${rep}.md`), log.join("\n"));
          writeFileSync(
            `${dir}.json`,
            JSON.stringify({ meta, summary: summarize(runs, models, reps), runs }, null, 2),
          );
          console.log(
            `${model} ${task.id} ${rep}: ${run.correct ? "dobra" : run.status === "ok" ? "zła" : run.status}, ${run.calls} wyw., $${run.usd.toFixed(3)}${run.status === "error" ? ` (${run.answer})` : ""}`,
          );
        }
      }
    }),
  );
  await mcp.close();

  console.table(summarize(runs, models, reps));
  const total = runs.reduce((sum, r) => sum + r.usd, 0);
  const fullCost =
    (total / (runs.filter((r) => r.usd > 0).length || 1)) * all.length * 5 * models.length;
  console.log(
    `Koszt: $${total.toFixed(2)}; całość (${all.length} × 5 × ${models.length}) ok. $${fullCost.toFixed(2)}`,
  );
  console.log(`Wyniki: ${dir}.json, transkrypty: ${dir}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
