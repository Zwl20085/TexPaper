export const hash: (b: Uint8Array | string) => string;
export const paperIn: (p: unknown) => boolean;
export function writeWhole(p: string, data: Uint8Array | string): Promise<void>;
