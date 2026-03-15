/* ═══════════════════════════════════════════════════════════════════════════
   Pixel Garden — Plant Catalog
   All available plants organized by terrain category
   ═══════════════════════════════════════════════════════════════════════════ */

const PLANTS = {
  land: [
    { emoji: '🌸', name: 'Cherry Blossom' },
    { emoji: '🌻', name: 'Sunflower' },
    { emoji: '🌷', name: 'Tulip' },
    { emoji: '🌹', name: 'Rose' },
    { emoji: '🌺', name: 'Hibiscus' },
    { emoji: '🌼', name: 'Blossom' },
    { emoji: '💐', name: 'Bouquet' },
    { emoji: '🪻', name: 'Lavender' },
    { emoji: '🌿', name: 'Herb' },
    { emoji: '🍀', name: 'Clover' },
    { emoji: '🌾', name: 'Wheat' },
    { emoji: '🌵', name: 'Cactus' },
    { emoji: '🍄', name: 'Mushroom' },
    { emoji: '🪴', name: 'Potted Plant' },
    { emoji: '🎋', name: 'Bamboo' },
    { emoji: '🎍', name: 'Pine' }
  ],
  water: [
    { emoji: '🪷', name: 'Lotus' },
    { emoji: '🌊', name: 'Wave' },
    { emoji: '🐸', name: 'Frog' },
    { emoji: '🦆', name: 'Duck' },
    { emoji: '🐟', name: 'Fish' },
    { emoji: '🪸', name: 'Coral' }
  ]
};

// Growth stages for animation
const GROWTH_STAGES = {
  SPROUT:  { emoji: '🌱', maxAge: 40 },   // 0-40 seconds
  GROWING: { emoji: '🌿', maxAge: 80 },   // 40-80 seconds
  FULL:    { emoji: null,  maxAge: Infinity } // 80+ seconds → show real emoji
};

function getGrowthEmoji(flower, now) {
  const created = new Date(flower.created_at + 'Z');
  const ageSec = (now - created) / 1000;

  if (ageSec < GROWTH_STAGES.SPROUT.maxAge) return GROWTH_STAGES.SPROUT.emoji;
  if (ageSec < GROWTH_STAGES.GROWING.maxAge) return GROWTH_STAGES.GROWING.emoji;
  return null; // null = show real flower emoji
}

function getAllPlantEmojis() {
  return [
    ...PLANTS.land.map(p => p.emoji),
    ...PLANTS.water.map(p => p.emoji)
  ];
}

function getPlantsForCategory(category) {
  return PLANTS[category] || [];
}

function isValidPlant(emoji, category) {
  const plants = PLANTS[category];
  if (!plants) return false;
  return plants.some(p => p.emoji === emoji);
}

// Export
window.PlantCatalog = {
  PLANTS,
  GROWTH_STAGES,
  getGrowthEmoji,
  getAllPlantEmojis,
  getPlantsForCategory,
  isValidPlant
};
