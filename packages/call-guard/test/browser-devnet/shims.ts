// B4: Node globals some midnight-js dependencies touch at runtime (injected by build.ts).
import { Buffer } from 'buffer';
(globalThis as any).Buffer ??= Buffer;
(globalThis as any).process ??= { env: {}, browser: true, version: '', versions: {}, nextTick: (f: (...a: any[]) => void, ...a: any[]) => queueMicrotask(() => f(...a)) };
