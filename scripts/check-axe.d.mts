export declare const WCAG_22_AA_TAGS: readonly string[]

export interface AxeViolation {
  readonly id: string
  readonly help: string
  readonly nodes: readonly { readonly target: readonly unknown[]; readonly html: string }[]
}

export interface AxeFinding {
  readonly code: string
  readonly type: "error"
  readonly message: string
  readonly context: string
  readonly selector: string
  readonly page: string
}

export declare function createAxeFindings(
  violations: readonly AxeViolation[],
  page: string,
): AxeFinding[]

export declare function runAxePass(
  files: readonly string[],
  executablePath: string,
): Promise<AxeFinding[]>
