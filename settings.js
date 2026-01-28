/**
 * eBay Deduplicator - reduce cognitive overload using ebay search
 * Copyright (c) 2026 Giacomo James Balestriere. All Rights Reserved.
 */

// Settings management
class SettingsManager {
  static load() {
    const defaults = {
      matchThreshold: 92,      // Image bridge sensitivity
      minKeywordOverlap: 2,    // Minimum shared words for a bridge
      bulkThreshold: 10,       // Cluster size to be flagged as 'Bulk'
      batchSize: 10,
      imagesPerListing: 3,
      maxCacheSize: 1000,
      // Deprecated/Secondary
      titleJaccardThreshold: 30 
    };
    try {
      const saved = localStorage.getItem('ebayDedupSettings');
      const settings = saved ? { ...defaults, ...JSON.parse(saved) } : defaults;
      return settings;
    } catch (e) {
      return defaults;
    }
  }
  
  static save(settings) {
    try {
      localStorage.setItem('ebayDedupSettings', JSON.stringify(settings));
    } catch {}
  }
}
