/**
 * eBay Deduplicator - reduce cognitive overload using ebay search
 * Copyright (c) 2026 Giacomo James Balestriere. All Rights Reserved.
 */
class UIManager {
  constructor(deduplicator) {
    this.deduplicator = deduplicator;
    this.ghosts = new Map();
    this.elementCache = new Map();
  }

  apply() {
    this.createSettingsPanel();
    this.cleanupOldUI();
    this.createBadges();
  }

  /**
   * Get cached element or query and cache it
   */
  getElement(elementId) {
    if (!this.elementCache.has(elementId)) {
      const el = document.querySelector(`[data-dedup-id="${elementId}"]`);
      if (el) this.elementCache.set(elementId, el);
    }
    return this.elementCache.get(elementId);
  }

  /**
   * Clear element cache
   */
  clearCache() {
    this.elementCache.clear();
  }

  /**
   * Hard Reset: Clears all UI state before reanalysis
   */
  cleanupOldUI() {
    // 1. Remove all injected UI elements
    document.querySelectorAll('.ebay-dedup-badge').forEach(b => b.remove());
    document.querySelectorAll('.dedup-expanded-container').forEach(c => c.remove());
    
    // 2. Restore all moved items using ghost map (handles expanded clusters)
    this.ghosts.forEach((ghost, elementId) => {
      const el = this.getElement(elementId);
      if (el && ghost && ghost.parentNode) {
        ghost.parentNode.replaceChild(el, ghost);
      }
    });
    
    // 3. Remove any orphaned ghost divs that might still be in DOM
    document.querySelectorAll('.dedup-ghost').forEach(g => g.remove());
    
    // 4. Clear tracking structures
    this.ghosts.clear();
    this.clearCache();

    // 5. Reset ALL listing styles and visibility to default state
    // This ensures every listing (including previous representatives) starts fresh
    this.deduplicator.listings.forEach(listing => {
      const el = this.getElement(listing.elementId);
      if (el) {
        el.style.display = '';
        el.style.border = '';
        el.style.backgroundColor = '';
        el.style.position = '';
        // Clear any data attributes that might have been set
        delete el.dataset.dedupProcessed;
      }
    });

    // 6. Hide duplicates for new clusters (only after clusters exist)
    if (this.deduplicator.clusters && this.deduplicator.clusters.length > 0) {
      this.deduplicator.clusters.forEach(cluster => {
        cluster.isExpanded = false;
        cluster.duplicates.forEach(dup => {
          const el = this.getElement(dup.listing.elementId);
          if (el) el.style.display = 'none';
        });
      });
    }
  }

  createBadges() {
    this.deduplicator.clusters.forEach(cluster => {
      const repEl = this.getElement(cluster.representative.elementId);
      if (!repEl) return;

      const badgeColor = '#ff4444';
      const label = `${cluster.duplicates.length + 1} sellers`;

      const badge = this.createBadgeElement(label, badgeColor);
      if (getComputedStyle(repEl).position === 'static') {
        repEl.style.position = 'relative';
      }
      repEl.appendChild(badge);

      // Mouse and keyboard handlers
      const toggleCluster = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (cluster.isExpanded) this.collapseCluster(cluster, badge);
        else this.expandCluster(cluster, badge);
      };

      badge.onclick = toggleCluster;
      badge.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggleCluster(e);
        }
      };
      badge.setAttribute('tabindex', '0');
      badge.setAttribute('role', 'button');
      badge.setAttribute('aria-label', `Show ${cluster.duplicates.length + 1} duplicate listings`);
    });
  }

  expandCluster(cluster, mainBadge) {
    const repEl = this.getElement(cluster.representative.elementId);
    if (!repEl) return;

    cluster.isExpanded = true;

    const container = document.createElement('div');
    container.className = 'dedup-expanded-container';
    container.id = `exp-${cluster.representative.elementId}`;
    container.style.cssText = `display: block;`;
    repEl.after(container);

    mainBadge.textContent = 'HIDE ALL';
    mainBadge.style.background = '#28a745';
    mainBadge.setAttribute('aria-label', 'Hide duplicate listings');

    // Batch DOM updates
    requestAnimationFrame(() => {
      cluster.duplicates.forEach(dup => {
        const el = this.getElement(dup.listing.elementId);
        if (!el) return;

        // Create ghost anchor
        const ghost = document.createElement('div');
        ghost.style.display = 'none';
        ghost.className = 'dedup-ghost';
        el.parentNode.replaceChild(ghost, el);
        this.ghosts.set(dup.listing.elementId, ghost);

        // Style the duplicate
        el.style.display = '';
        el.style.border = '2px solid #28a745';
        el.style.backgroundColor = '#f0fff4';
        
        // Add hide button
        const itemHideBtn = this.createBadgeElement('HIDE ALL', '#28a745');
        itemHideBtn.style.fontSize = '10px';
        itemHideBtn.style.padding = '4px 8px';
        el.appendChild(itemHideBtn);
        
        const hideHandler = (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.collapseCluster(cluster, mainBadge);
          repEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        };

        itemHideBtn.onclick = hideHandler;
        itemHideBtn.onkeydown = (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            hideHandler(e);
          }
        };
        itemHideBtn.setAttribute('tabindex', '0');
        itemHideBtn.setAttribute('role', 'button');

        container.appendChild(el);
      });
    });
  }

  collapseCluster(cluster, mainBadge) {
    cluster.isExpanded = false;

    // Batch DOM updates
    requestAnimationFrame(() => {
      cluster.duplicates.forEach(dup => {
        const el = this.getElement(dup.listing.elementId);
        if (!el) return;

        // Hide and remove badges
        el.style.display = 'none';
        el.style.border = '';
        el.style.backgroundColor = '';
        el.querySelectorAll('.ebay-dedup-badge').forEach(b => {
          if (b.textContent === 'HIDE ALL') b.remove();
        });

        // Restore to original position using ghost
        const ghost = this.ghosts.get(dup.listing.elementId);
        if (ghost && ghost.parentNode) {
          ghost.parentNode.replaceChild(el, ghost);
          this.ghosts.delete(dup.listing.elementId);
        }
      });

      // Remove container
      const container = document.getElementById(`exp-${cluster.representative.elementId}`);
      if (container) container.remove();

      // Reset main badge
      mainBadge.textContent = `${cluster.duplicates.length + 1} sellers`;
      mainBadge.style.background = '#ff4444';
      mainBadge.setAttribute('aria-label', `Show ${cluster.duplicates.length + 1} duplicate listings`);
    });
  }

  createBadgeElement(text, color) {
    const badge = document.createElement('div');
    badge.className = 'ebay-dedup-badge';
    badge.style.cssText = `
      position: absolute; top: 10px; right: 10px;
      background: ${color}; color: white;
      padding: 6px 14px; border-radius: 4px;
      font-weight: bold; font-size: 12px;
      z-index: 1000; cursor: pointer;
      box-shadow: 0 4px 8px rgba(0,0,0,0.4);
    `;
    badge.textContent = text;
    return badge;
  }

  createSettingsPanel() {
    const existing = document.getElementById('ebay-dedup-settings');
    if (existing) existing.remove();
    
    const settings = this.deduplicator.settings;
    const panel = document.createElement('div');
    panel.id = 'ebay-dedup-settings';
    panel.style.cssText = `
      position: fixed; top: 10px; right: 10px; 
      background: white; border: 2px solid #333; 
      border-radius: 8px; padding: 15px; 
      z-index: 10001; font-family: sans-serif; 
      box-shadow: 0 4px 12px rgba(0,0,0,0.3); 
      width: 280px;
    `;
    
    panel.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
        <strong>eBay Deduplicator</strong>
        <button id="ebay-dedup-close" style="border:none; background:none; cursor:pointer; font-size: 22px;" aria-label="Close settings">&times;</button>
      </div>
      <label style="display:block; margin-bottom:10px;">
        <div style="display:flex; justify-content:space-between; font-size:12px;">
          <span>Sensitivity</span>
          <span id="match-val">${settings.matchThreshold}%</span>
        </div>
        <input type="range" id="match-threshold" min="70" max="99" value="${settings.matchThreshold}" style="width:100%;" aria-label="Match threshold">
      </label>
      <label style="display:block; margin-bottom:15px;">
        <div style="display:flex; justify-content:space-between; font-size:12px;">
          <span>Keyword Overlap</span>
          <span id="keyword-val">${settings.minKeywordOverlap || 3}</span>
        </div>
        <input type="range" id="keyword-overlap" min="1" max="6" value="${settings.minKeywordOverlap || 3}" style="width:100%;" aria-label="Minimum keyword overlap">
      </label>
      <button id="ebay-dedup-rerun" style="width: 100%; padding: 10px; background: #0066cc; color: white; border: none; border-radius: 4px; cursor: pointer; font-weight: bold;">
        RERUN ANALYSIS
      </button>
      <div id="ebay-dedup-status" style="margin-top: 10px; font-size: 11px; color: #666; text-align: center; min-height: 16px;"></div>
    `;
    
    document.body.appendChild(panel);
    this.attachEvents();
  }

  attachEvents() {
    const s = this.deduplicator.settings;
    
    // Slider updates
    document.getElementById('match-threshold').oninput = (e) => {
      document.getElementById('match-val').textContent = e.target.value + '%';
      s.matchThreshold = parseInt(e.target.value);
    };
    
    document.getElementById('keyword-overlap').oninput = (e) => {
      document.getElementById('keyword-val').textContent = e.target.value;
      s.minKeywordOverlap = parseInt(e.target.value);
    };
    
    // Close button (mouse and keyboard)
    const closeBtn = document.getElementById('ebay-dedup-close');
    const closePanel = () => {
      const panel = document.getElementById('ebay-dedup-settings');
      if (panel) panel.remove();
    };
    closeBtn.onclick = closePanel;
    closeBtn.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        closePanel();
      }
    };
    
    // Escape key handler
    const handleEscape = (e) => {
      if (e.key === 'Escape') {
        closePanel();
        document.removeEventListener('keydown', handleEscape);
      }
    };
    document.addEventListener('keydown', handleEscape);
    
    // Rerun button with loading state
    document.getElementById('ebay-dedup-rerun').onclick = async () => {
      const btn = document.getElementById('ebay-dedup-rerun');
      const status = document.getElementById('ebay-dedup-status');
      
      try {
        // Disable button and show loading
        btn.disabled = true;
        btn.textContent = 'ANALYZING...';
        status.textContent = 'Processing...';
        
        // Save settings
        SettingsManager.save(s);
        
        // Reset deduplicator (clears clusters)
        this.deduplicator.reset();
        
        // Clean up UI (now safe since clusters are cleared)
        this.cleanupOldUI();
        
        // Run new analysis
        await this.deduplicator.run();
        
        // Success feedback
        status.textContent = 'Complete!';
        setTimeout(() => {
          status.textContent = '';
        }, 2000);
        
      } catch (error) {
        console.error('Rerun failed:', error);
        status.textContent = 'Error - please refresh page';
        status.style.color = '#ff4444';
      } finally {
        btn.disabled = false;
        btn.textContent = 'RERUN ANALYSIS';
      }
    };
  }
}
