// Rozmiar tools/list i przykładowych odpowiedzi: npm run measure:context (odpytuje bazy na żywo).
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const size = (value: unknown): number => Buffer.byteLength(JSON.stringify(value));

for (const mode of ["router", "granular"]) {
  const client = new Client({ name: "measure-context", version: "1.0.0" });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ["--import", "tsx", "src/index.ts", `--mode=${mode}`],
      stderr: "ignore",
    }),
  );
  const { tools } = await client.listTools();
  console.log(
    `${mode}: ${tools.length} tools, tools/list ${size(tools)} B, instructions ${Buffer.byteLength(client.getInstructions() ?? "")} B`,
  );
  if (mode === "router") {
    for (const [name, args] of [
      ["list_sources", {}],
      ["list_sources", { category: "nauka" }],
      ["search", { query: "kopernik" }],
      ...["nauka", "dane", "prawo", "normy", "kultura"].map(
        (category) => ["search", { query: "kopernik", category }] as const,
      ),
      ["get_record", { id: "isap:DU/1997/483" }],
    ] as const) {
      const started = Date.now();
      const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 90_000 });
      const text = (result.content as Array<{ text?: string }>).map((c) => c.text ?? "").join("");
      console.log(
        `  ${name} ${JSON.stringify(args)}: ${Buffer.byteLength(text)} B, ${text.length} znaków, ${Date.now() - started} ms${result.isError ? " ERROR" : ""}`,
      );
    }
  } else {
    const largest = [...tools].sort((a, b) => size(b) - size(a)).slice(0, 5);
    for (const tool of largest) console.log(`  ${tool.name}: ${size(tool)} B`);
  }
  await client.close();
}
