/** Count direct dependents only: relationship.faction is the subject, targets are its overlords. */
export default function victorySettlementCounts({ settlements = [], factionNames = [], relationships = [], includeDependents = true }) {
  const ownership = new Map();
  for (const [index, settlement] of settlements.entries()) {
    if (!settlement.faction || (settlement.category && settlement.category !== 'settlement')) continue;
    if (!ownership.has(settlement.faction)) ownership.set(settlement.faction, { regions: new Set(), capital: settlement.region });
    const owned = ownership.get(settlement.faction);
    owned.regions.add(settlement.region || settlement.id || `unnamed-${index}`);
  }
  const subjects = new Map();
  for (const { faction, relation, targets = [] } of relationships) {
    if (!['client_of', 'protectorate_of'].includes(relation) || !faction) continue;
    for (const overlord of targets) {
      if (!overlord || overlord === faction) continue;
      if (!subjects.has(overlord)) subjects.set(overlord, new Map());
      const direct = subjects.get(overlord);
      // A repeated or conflicting row must never count the same subject twice.
      if (!direct.has(faction) || relation === 'protectorate_of') direct.set(faction, relation);
    }
  }
  return new Map([...new Set([...factionNames, ...ownership.keys()])].map(faction => {
    const owned = ownership.get(faction);
    const counts = { owned: owned?.regions.size || 0, clients: 0, protectorates: 0, capital: owned?.capital };
    for (const [subject, relation] of subjects.get(faction) || []) {
      const key = relation === 'client_of' ? 'clients' : 'protectorates';
      counts[key] += ownership.get(subject)?.regions.size || 0;
    }
    counts.total = counts.owned + (includeDependents ? counts.clients + counts.protectorates : 0);
    return [faction, counts];
  }));
}

/** This checks settlement thresholds, not hold_regions or outlive requirements. */
export function victorySettlementChecks(winConditions, counts) {
  return Object.entries(winConditions || {}).map(([faction, condition]) => {
    const count = counts.get(faction) || { owned: 0, clients: 0, protectorates: 0, total: 0 };
    const met = value => value !== undefined && value !== null && value !== '' && Number.isFinite(Number(value)) && Number(value) <= count.total;
    const campaigns = [];
    if (met(condition.takeRegions)) campaigns.push('Long');
    if (met(condition.short?.takeRegions)) campaigns.push('Short');
    return { faction, ...count, campaigns, longTarget: condition.takeRegions, shortTarget: condition.short?.takeRegions };
  });
}
