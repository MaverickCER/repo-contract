/** The command and arguments that run a package manager on this platform, with no shell. */
export declare function installCommand(
  manager: string,
  args: readonly string[],
  host: { readonly platform: string; readonly execPath: string; readonly managerScript?: string },
): { command: string; args: string[] }
