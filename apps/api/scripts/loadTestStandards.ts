import { resolve } from "node:path";
import { runCommand } from "./runCommand";

const STANDARDS_FILES = ["usa-swimming-2024-2028.csv", "isl-qualifying.csv"];

// Loads the time standards into whatever DATABASE_URL points at, so call
// applyTestEnv() first. The loader upserts, so running it again is safe.
export async function loadTestStandards(): Promise<void> {
  const importScript = resolve(__dirname, "standardsImport.ts");
  const standardsFolder = resolve(__dirname, "../../..", "data/time-standards");
  for (const fileName of STANDARDS_FILES) {
    await runCommand("pnpm", [
      "exec",
      "tsx",
      importScript,
      "--load",
      "--file",
      resolve(standardsFolder, fileName),
    ]);
  }
}
