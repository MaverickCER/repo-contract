export declare function createKebabSlug(title: string): string

export declare function computeNextAdrNumber(entries: readonly string[]): string

export declare function createAdr(
  root: string,
  title: string,
): Promise<{ readonly number: string; readonly slug: string; readonly filePath: string }>
