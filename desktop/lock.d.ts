export function lockOf(file: string): Promise<string>;
export function locked<T>(file: string, f: () => Promise<T>, wait?: number): Promise<T>;
