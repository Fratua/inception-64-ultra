// ABOUTME: TLB controller module exports.
// ABOUTME: Provides I-TLB, D-TLB, and page table walker controllers.

export {
  ITLBController,
  createITLBController,
  type ITLBResult,
  type ITLBStats,
} from './ITLBController';

export {
  DTLBController,
  createDTLBController,
  DTLBAccessType,
  type DTLBResult,
  type DTLBStats,
} from './DTLBController';

export {
  PageTableWalker,
  createPageTableWalker,
  type PTWResult,
  type PTWMemoryRequest,
} from './PageTableWalker';
