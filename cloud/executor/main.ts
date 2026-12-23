import { PACKAGE_VERSION_FALLBACK } from "../../src/server.js";
import { createExecutor } from "./server.js";

const key = process.env.EXECUTOR_KEY?.trim();
if (!key) throw new Error("Brak EXECUTOR_KEY");

// Bez komunikatu błędu, bo może zawierać adres z frazą użytkownika.
process.on("unhandledRejection", (reason: unknown) => {
  const frames = reason instanceof Error ? reason.stack?.split("\n").filter((line) => /^\s+at /.test(line)).slice(0, 5) : [];
  console.error("unhandledRejection", reason instanceof Error ? reason.name : typeof reason, frames);
});

createExecutor(key).listen(8080, () => console.log(`Polish Academic executor ${PACKAGE_VERSION_FALLBACK}, port 8080`));
