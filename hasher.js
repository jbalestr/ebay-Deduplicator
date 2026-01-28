/**
 * eBay Deduplicator - reduce cognitive overload using ebay search
 * Copyright (c) 2026 Giacomo James Balestriere. All Rights Reserved.
 */

// Image hashing for duplicate detection
class ImageHasher {
  static async hashImage(imgUrl) {
    try {
      const response = await fetch(imgUrl);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      
      const blob = await response.blob();
      const bitmap = await createImageBitmap(blob);
      
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      canvas.width = canvas.height = 16;
      
      ctx.drawImage(bitmap, 0, 0, 16, 16);
      bitmap.close();
      
      const data = ctx.getImageData(0, 0, 16, 16).data;
      
      let sum = 0;
      const grayscale = [];
      for (let i = 0; i < data.length; i += 4) {
        const gray = (data[i] + data[i + 1] + data[i + 2]) / 3;
        grayscale.push(gray);
        sum += gray;
      }
      const avg = sum / grayscale.length;
      
      let hash = '';
      for (let val of grayscale) hash += val > avg ? '1' : '0';
      
      canvas.width = canvas.height = 0;
      return hash;
    } catch (e) {
      return null;
    }
  }
  
  static similarity(h1, h2) {
    if (!h1 || !h2 || h1.length !== h2.length) return 0;
    let distance = 0;
    for (let i = 0; i < h1.length; i++) {
      if (h1[i] !== h2[i]) distance++;
    }
    return ((h1.length - distance) / h1.length) * 100;
  }
  
  // Compute Jaccard similarity for fuzzy title matching
  static jaccardSimilarity(str1, str2) {
    const normalize = (str) => str.toLowerCase()
      .replace(/[^\w\s]/g, '')
      .split(/\s+/)
      .filter(w => w.length > 2);
    
    const set1 = new Set(normalize(str1));
    const set2 = new Set(normalize(str2));
    
    const intersection = new Set([...set1].filter(x => set2.has(x)));
    const union = new Set([...set1, ...set2]);
    
    return union.size === 0 ? 0 : (intersection.size / union.size) * 100;
  }
}
