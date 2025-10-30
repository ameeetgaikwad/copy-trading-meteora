/**
 * Main Export Index
 * Central export point for all refactored modules
 */

// Core exports
export * from './core/config';
export * from './core/constants';
export * from './core/types';

// Infrastructure exports
export * from './infrastructure/database';
export * from './infrastructure/blockchain/solana';

// Application exports
export * from './application/lifecycle.manager';

// Note: Feature modules will be added as they are migrated
// export * from './features/telegram';
// export * from './features/liquidity';
// export * from './features/trading';
// export * from './features/wallet';
// export * from './features/referral';
