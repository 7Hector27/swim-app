import { spawn } from "node:child_process";

export function runCommand(command: string, args: string[]): Promise<void> {
  return new Promise((resolveFn, rejectFn) => {
    const child = spawn(command, args, {
      stdio: "inherit",
      shell: process.platform === "win32",
    });
    child.on("exit", (code) => {
      if (code === 0) {
        resolveFn();
      } else {
        rejectFn(new Error(`${command} ${args.join(" ")} exited with code ${code ?? "null"}`));
      }
    });
    child.on("error", (error) => {
      rejectFn(error);
    });
  });
}
