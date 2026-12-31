/**
 * The default `env` for tests that don't exercise `env`/`inheritEnv` behavior: `process.env`
 * itself, by reference (never copied), as a consumer would pass it.
 * See specs/capabilities.md.
 */
export const testEnv: NodeJS.ProcessEnv = process.env
