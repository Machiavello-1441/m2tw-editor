import victorySettlementCounts from '@/components/map/victorySettlementCounts';

/** Keep the faction's own first settlement as its capital, even when subjects are included. */
export default function autoVictoryConditions({ winConditions, factionNames = [], settlements = [], relationships = [], includeDependents = true, longMultiplier = 5, shortMultiplier = 3 }) {
  const updated = { ...winConditions };
  const counts = victorySettlementCounts({
    settlements, relationships, includeDependents,
    factionNames: [...factionNames, ...Object.keys(updated)],
  });
  for (const [faction, { total: count, capital }] of counts) {
    const current = updated[faction] || {};
    updated[faction] = {
      ...current,
      takeRegions: count * longMultiplier,
      holdRegions: capital ? [capital] : [],
      outlive: current.outlive || [],
      short: {
        ...current.short,
        takeRegions: count * shortMultiplier,
        holdRegions: capital ? [capital] : [],
        outlive: current.short?.outlive || [],
      },
    };
  }
  return updated;
}
