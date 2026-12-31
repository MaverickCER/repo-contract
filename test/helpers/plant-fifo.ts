import { execFileSync } from "node:child_process"

/**
 * Creates a FIFO at `target` with the POSIX `mkfifo` utility: Node.js has no API that creates
 * one. Callers skip on Windows, which has no FIFOs.
 * @param target - where to create it.
 */
export function plantFifo(target: string): void {
  execFileSync("mkfifo", [target])
}
