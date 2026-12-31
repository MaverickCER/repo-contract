/** Whether `entry` (`process.argv[1]` by default) and `moduleUrl` name the same file once every link is resolved (see is-main.mjs). */
export function getIsMain(moduleUrl: string, entry?: string): boolean
