// Globals of PocketBase's JS hooks (goja) that pocketbase-0.43.3.d.ts does not declare.
// pocketbase-0.43.3.d.ts is PocketBase's own pb_data/types.d.ts, copied from that version.
declare const console: {
  log(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
};
/** CommonJS-style require of another file (paths start at `__hooks`). Cast the result. */
declare function require(path: string): unknown;
