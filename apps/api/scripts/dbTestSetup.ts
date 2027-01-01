// Fills a freshly reset test database: migrations, skills catalog, then time
// standards. `pnpm db:test:reset` runs this right after the wipe.

import { resolve } from "node:path";
import { applyTestEnv } from "./applyTestEnv";
import { loadTestStandards } from "./loadTestStandards";
import { runCommand } from "./runCommand";

async function main(): Promise<void> {
  applyTestEnv();
  await runCommand("pnpm", ["exec", "tsx", resolve(__dirname, "..", "src/db/migrate.ts")]);
  await runCommand("pnpm", ["exec", "tsx", resolve(__dirname, "..", "src/db/scripts/syncCatalog.ts")]);
  await loadTestStandards();
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
