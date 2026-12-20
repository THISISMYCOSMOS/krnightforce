// Kept for compatibility: the journal now lives in core/ (types, hash) and journal/ (stores).
export * from './core/types.ts';
export { keyOf, stateHash } from './core/hash.ts';
export { FileJournalStore } from './journal/file.ts';
export { MemoryJournalStore } from './journal/memory.ts';
