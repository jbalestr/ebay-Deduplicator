/**
 * eBay Deduplicator - reduce cognitive overload using ebay search
 * Copyright (c) 2026 Giacomo James Balestriere. All Rights Reserved.
 */

// Core deduplication logic
class EbayDeduplicator {
  constructor() {
    this.listings = [];
    this.clusters = [];
    this.settings = SettingsManager.load();
    this.hashCache = new Map();
    this.parent = new Map(); // Union-Find parent tracker
    this.ui = new UIManager(this);
    this.stats = { comparisons: 0, cacheHits: 0, cacheMisses: 0 };
    
    // Config for eBay DOM selectors and optimization
    this.config = {
      itemSelectors: ['.s-item', '.s-card', 'li[class*="item"]'],
      skipClasses: ['s-item--ad', 'ad'],
      titleSelectors: ['.su-card-container__header', '.s-item__title', 'span[role="heading"]', 'h3'],
      imageHost: 'ebayimg.com',
      earlyExitThreshold: 99.5, // Similarity at which we stop comparing a pair
      minKeywordLength: 3, // Minimum word length for keyword matching
      minListingsThreshold: 20, // Minimum listings to trigger stability check
      priceBucketSize: 10, // Dollar range for price bucketing optimization
      maxMatchesPerItem: 50 // Stop comparing if item already has this many matches
    };
    
    // Pre-compile regex for title cleanup
    this.titleCleanupRegex = /Opens in a new window or tab|New listing|Brand new/gi;
  }
  
  reset() {
    this.listings = [];
    this.clusters = [];
    this.parent.clear();
    this.stats = { comparisons: 0, cacheHits: 0, cacheMisses: 0 };
    this.pruneHashCache();
  }
  
  pruneHashCache() {
    if (this.hashCache.size > this.settings.maxCacheSize) {
      const toDelete = this.hashCache.size - this.settings.maxCacheSize;
      const keys = this.hashCache.keys();
      for (let i = 0; i < toDelete; i++) {
        const key = keys.next().value;
        if (key) this.hashCache.delete(key);
      }
      console.log(`Pruned hash cache to ${this.hashCache.size} entries`);
    }
  }
  
  async waitForListingsToLoad() {
    const maxAttempts = 25;
    const delay = 150;
    let previousCount = 0;
    let stableCount = 0;
    const minListings = this.config.minListingsThreshold;
    
    // Wait until listing count stabilizes (no new items for 2 checks)
    for (let i = 0; i < maxAttempts; i++) {
      let items;
      for (const selector of this.config.itemSelectors) {
        items = document.querySelectorAll(selector);
        if (items.length > 0) break;
      }
      
      const currentCount = items ? items.length : 0;
      
      // Start checking stability once we have listings (lower threshold or any count after 10 attempts)
      const shouldCheckStability = currentCount >= minListings || (i >= 10 && currentCount > 0);
      
      if (shouldCheckStability && currentCount === previousCount) {
        stableCount++;
        if (stableCount >= 2) {
          // Shorter buffer since we're already stable
          await new Promise(resolve => setTimeout(resolve, 300));
          console.log(`✓ Detected ${currentCount} stable listings`);
          return true;
        }
      } else {
        stableCount = 0;
      }
      
      previousCount = currentCount;
      await new Promise(resolve => setTimeout(resolve, delay));
    }
    
    console.warn('Listing detection timed out, proceeding with current results');
    return false;
  }

  async extractListings() {
    console.log('Scanning eBay search results...');
    
    try {
      // Wait for dynamic content to fully load
      await this.waitForListingsToLoad();
      
      let items;
      for (const selector of this.config.itemSelectors) {
        items = document.querySelectorAll(selector);
        if (items.length > 0) break;
      }
      
      if (!items || items.length === 0) {
        console.warn('No listings found on page');
        return;
      }
      
      for (const item of items) {
        try {
          if (this.config.skipClasses.some(cls => item.classList.contains(cls))) continue;
          
          const img = item.querySelector('img');
          if (!img || !img.src) continue;

          // 1. Detect Multi-Item/Variation Hubs
          const priceEl = item.querySelector('[class*="price"]');
          const priceText = priceEl ? priceEl.textContent : '';
          const isMulti = priceText.includes(' to ') || priceText.includes('–') || item.innerText.includes('More options');

          const allImages = Array.from(item.querySelectorAll('img'))
            .map(i => i.src)
            .filter(src => src && src.includes(this.config.imageHost));
          
          let title = 'Unknown';
          for (const selector of this.config.titleSelectors) {
            const titleEl = item.querySelector(selector);
            if (titleEl) {
              title = titleEl.textContent
                .replace(this.titleCleanupRegex, '')
                .trim();
              break;
            }
          }
          
          if (title.includes('Shop on eBay') || title.length < 10) continue;
          
          const listing = {
            elementId: `ebay-dedup-${this.listings.length}`,
            imgUrl: img.src,
            additionalImages: allImages.filter(src => src !== img.src),
            price: priceText.trim() || 'N/A',
            priceValue: this.parsePrice(priceText),
            title,
            isMulti, // Flag for stricter bridge validation
            hashes: [],
            matchCount: 0 // Track number of matches for early termination
          };
          
          this.listings.push(listing);
          item.setAttribute('data-dedup-id', listing.elementId);
        } catch (err) {
          console.warn('Failed to extract listing:', err);
          continue;
        }
      }
      console.log(`Extracted ${this.listings.length} listings`);
    } catch (err) {
      console.error('Failed to extract listings:', err);
    }
  }
  
  parsePrice(priceText) {
    // Extract first numeric value from price string
    const match = priceText.replace(/,/g, '').match(/[\d.]+/);
    return match ? parseFloat(match[0]) : 0;
  }

  async hashAllImages() {
    const tasks = [];
    for (const listing of this.listings) {
      // Prioritize primary image + random samples up to limit
      const urls = [listing.imgUrl, ...listing.additionalImages].slice(0, this.settings.imagesPerListing);
      for (const url of urls) {
        if (this.hashCache.has(url)) {
          listing.hashes.push(this.hashCache.get(url));
          this.stats.cacheHits++;
        } else {
          tasks.push({ listing, url });
          this.stats.cacheMisses++;
        }
      }
    }
    
    let processedCount = 0;
    for (let i = 0; i < tasks.length; i += this.settings.batchSize) {
      const batch = tasks.slice(i, i + this.settings.batchSize);
      await Promise.all(batch.map(async task => {
        try {
          const hash = await ImageHasher.hashImage(task.url);
          if (hash) {
            task.listing.hashes.push(hash);
            this.hashCache.set(task.url, hash);
          }
        } catch (err) {
          console.warn(`Failed to hash image: ${task.url}`, err);
        }
      }));
      processedCount += batch.length;
      this.updateProgress(`Hashing images... ${Math.min(100, Math.round((processedCount / tasks.length) * 100))}%`);
    }
  }

  // Union-Find: Find root with path compression
  find(x) {
    if (!this.parent.has(x)) this.parent.set(x, x);
    if (this.parent.get(x) !== x) {
      this.parent.set(x, this.find(this.parent.get(x)));
    }
    return this.parent.get(x);
  }
  
  // Union-Find: Union two sets
  union(x, y) {
    const rootX = this.find(x);
    const rootY = this.find(y);
    if (rootX !== rootY) {
      this.parent.set(rootY, rootX);
      return true;
    }
    return false;
  }

  // Calculate significant keyword overlap to prevent category collapse
  getKeywordOverlap(t1, t2) {
    const minLen = this.config.minKeywordLength;
    const s1 = new Set(t1.toLowerCase().split(/\s+/).filter(w => w.length > minLen));
    const s2 = t2.toLowerCase().split(/\s+/).filter(w => w.length > minLen);
    return s2.filter(w => s1.has(w)).length;
  }

  // Create price buckets for optimization
  bucketByPrice(listings) {
    const buckets = new Map();
    listings.forEach((listing, idx) => {
      const bucket = Math.floor(listing.priceValue / this.config.priceBucketSize);
      // Add to current bucket and adjacent buckets (±1) to catch price variations
      for (let b = bucket - 1; b <= bucket + 1; b++) {
        if (!buckets.has(b)) buckets.set(b, []);
        buckets.get(b).push(idx);
      }
    });
    return buckets;
  }

  findDuplicates() {
    this.parent.clear();
    this.stats.comparisons = 0;
    this.updateProgress('Building graph...');
    
    // Create price buckets for spatial optimization
    const buckets = this.bucketByPrice(this.listings);
    const compared = new Set(); // Track which pairs we've already compared
    
    // Compare only within and adjacent price buckets
    for (const [bucket, indices] of buckets) {
      for (let i = 0; i < indices.length; i++) {
        const idxA = indices[i];
        const listA = this.listings[idxA];
        
        // Early termination: skip if this item already has too many matches
        if (listA.matchCount >= this.config.maxMatchesPerItem) continue;
        
        for (let j = i + 1; j < indices.length; j++) {
          const idxB = indices[j];
          const listB = this.listings[idxB];
          
          // Skip if already compared or if B has too many matches
          const pairKey = `${Math.min(idxA, idxB)}-${Math.max(idxA, idxB)}`;
          if (compared.has(pairKey) || listB.matchCount >= this.config.maxMatchesPerItem) continue;
          
          compared.add(pairKey);
          this.stats.comparisons++;
          
          let maxSim = 0;

          // Photo Bridging Logic
          if (listA.hashes.length > 0 && listB.hashes.length > 0) {
            for (const h1 of listA.hashes) {
              for (const h2 of listB.hashes) {
                maxSim = Math.max(maxSim, ImageHasher.similarity(h1, h2));
                if (maxSim >= this.config.earlyExitThreshold) break;
              }
              if (maxSim >= this.config.earlyExitThreshold) break;
            }
          }

          // Bridge Gatekeeper: Similarity + Title Overlap
          if (maxSim >= this.settings.matchThreshold) {
            const overlap = this.getKeywordOverlap(listA.title, listB.title);
            
            // Require stricter overlap if one is a multi-item hub to prevent unrelated mergers
            const threshold = (listA.isMulti || listB.isMulti) ? 
                              (this.settings.minKeywordOverlap + 2) : 
                               this.settings.minKeywordOverlap;
            
            if (overlap >= threshold) {
              this.union(idxA, idxB);
              listA.matchCount++;
              listB.matchCount++;
            }
          }
        }
      }
    }
    
    console.log(`Optimization: ${this.stats.comparisons} comparisons (vs ${(this.listings.length * (this.listings.length - 1)) / 2} full N²)`);
    this.buildClustersFromUnionFind();
  }
  
  buildClustersFromUnionFind() {
    const groups = new Map();
    // Group all connected nodes by their root
    for (let i = 0; i < this.listings.length; i++) {
      const root = this.find(i);
      if (!groups.has(root)) groups.set(root, []);
      groups.get(root).push(this.listings[i]);
    }
    
    this.clusters = [];
    for (const [root, members] of groups) {
      if (members.length > 1) {
        // Pick best representative: most images, then highest price
        const representative = members.reduce((best, current) => {
          const bestScore = best.hashes.length * 1000 + best.priceValue;
          const currentScore = current.hashes.length * 1000 + current.priceValue;
          return currentScore > bestScore ? current : best;
        });
        
        this.clusters.push({
          representative,
          // Label as 'Linked' to reflect transitive graph bridging
          duplicates: members.filter(m => m !== representative).map(m => ({ listing: m, similarity: 'Linked' })),
          isBulk: members.length >= (this.settings.bulkThreshold || 10) 
        });
      }
    }
  }

  updateProgress(message) {
    const panel = document.getElementById('ebay-dedup-settings');
    if (panel) {
      let statusDiv = panel.querySelector('.dedup-status');
      if (!statusDiv) {
        statusDiv = document.createElement('div');
        statusDiv.className = 'dedup-status';
        statusDiv.style.cssText = 'margin-top: 10px; font-size: 11px; color: #06c; font-weight: bold;';
        panel.appendChild(statusDiv);
      }
      statusDiv.textContent = message;
    }
  }
  
  displayResults() {
    const totalDups = this.clusters.reduce((sum, c) => sum + c.duplicates.length, 0);
    const div = "---------------------------------------------";
    
    console.log(`\n${div}`);
    console.log(`%cGRAPH SUMMARY`, 'font-weight: bold; font-size: 12px; color: #0f0;');
    console.log(`Total Scanned: ${this.listings.length}`);
    console.log(`Unique Items:  ${this.listings.length - totalDups}`);
    console.log(`Clusters:      ${this.clusters.length}`);
    console.log(`Hidden Dups:   ${totalDups}`);
    console.log(`%cPERFORMANCE`, 'font-weight: bold; color: #0af;');
    console.log(`Comparisons:   ${this.stats.comparisons.toLocaleString()}`);
    console.log(`Cache Hits:    ${this.stats.cacheHits}`);
    console.log(`Cache Misses:  ${this.stats.cacheMisses}`);
    console.log(`Cache Hit %:   ${this.stats.cacheHits + this.stats.cacheMisses > 0 ? Math.round((this.stats.cacheHits / (this.stats.cacheHits + this.stats.cacheMisses)) * 100) : 0}%`);
    console.log(`${div}\n`);
    
    if (this.clusters.length > 0) {
      const sorted = [...this.clusters].sort((a, b) => b.duplicates.length - a.duplicates.length);
      
      sorted.forEach((c, idx) => {
        const type = c.isBulk ? '%c[BULK GROUP]' : '%c[SIMILAR]';
        const color = c.isBulk ? 'color: #888;' : 'color: #fa0;';
        
        console.groupCollapsed(`${type} Bucket #${idx + 1} (${c.duplicates.length + 1} items)`, color + 'font-weight: bold;');
        console.log(`%cREP: ${c.representative.price} - ${c.representative.title}`, 'color: #0af; font-weight: bold;');
        
        c.duplicates.forEach((d, i) => {
          console.log(`%c${i + 1}. ${d.listing.price} - ${d.listing.title}`, 'color: #ccc;');
        });
        console.groupEnd();
      });
    }
    
    this.ui.apply();
  }
  
  async run() {
    this.updateProgress('Extracting listings...');
    await this.extractListings();
    if (this.listings.length === 0) return;
    
    await this.hashAllImages();
    this.findDuplicates();
    
    this.updateProgress('Complete!');
    this.displayResults();
  }
}