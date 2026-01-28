/**
 * eBay Deduplicator - reduce cognitive overload using ebay search
 * Copyright (c) 2026 Giacomo James Balestriere. All Rights Reserved.
 */

// Entry point - loads after all other files
console.log('eBay Deduplicator Loaded');
setTimeout(() => {
  const deduplicator = new EbayDeduplicator();
  deduplicator.run();
}, 2000);
