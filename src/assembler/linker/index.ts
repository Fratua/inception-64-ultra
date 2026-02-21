// ABOUTME: Linker module exports.
// ABOUTME: Re-exports all linker components for convenient importing.

export { Linker, LinkerError, link, type LinkerOptions } from './Linker';
export {
  SectionManager,
  SymbolTable,
  createSection,
  DEFAULT_SECTIONS,
  type Section,
  type SectionFlags,
} from './Sections';
export {
  RelocationManager,
  applyRelocation,
  validateRelocations,
  createRelocation,
  type RelocationEntry,
} from './Relocations';
