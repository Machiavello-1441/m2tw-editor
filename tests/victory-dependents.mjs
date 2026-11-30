import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bundle = await build({
  absWorkingDir: root, stdin: { resolveDir: root, contents: `
    export { default as counts, victorySettlementChecks as check } from './src/components/map/victorySettlementCounts';
    export { default as update } from './src/components/map/autoVictoryConditions';
    export { parseDescrStrat, parseWinConditions, serializeWinConditions } from './src/components/map/stratParser';
  ` }, bundle: true, write: false, format: 'esm', platform: 'node',
  alias: { '@': path.join(root, 'src') }, logLevel: 'silent',
});
const { counts, check, update, parseDescrStrat, parseWinConditions, serializeWinConditions } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const city = (region, faction) => ({ category: 'settlement', region, faction });
const relation = (faction, type, ...targets) => ({ faction, relation: type, targets });
const settlements = [
  city('Grenoble_Province', 'dauphine'),
  ...['Brianon', 'ChteauQueyras', 'Oulx', 'Casteldelfino'].map(name => city(name + '_Province', 'escartons')),
  city('Troyes_Province', 'france'), city('Paris_Province', 'france'),
  city('Genoa_Province', 'genoa'), city('Noli_Province', 'noli'),
];
const relationships = [
  relation('dauphine', 'client_of', 'france'),
  relation('escartons', 'protectorate_of', 'dauphine'),
  relation('genoa', 'protectorate_of', 'france'),
  relation('noli', 'client_of', 'genoa'),
];
const winConditions = { dauphine: { takeRegions: 5, holdRegions: ['Grenoble_Province'], outlive: [],
  short: { takeRegions: 3, holdRegions: ['Grenoble_Province'], outlive: [] } } };

test('Dauphine counts Grenoble plus four Escartons cities and flags both starting targets', () => {
  const result = counts({ settlements, relationships });
  assert.deepEqual(result.get('dauphine'), { owned: 1, clients: 0, protectorates: 4, capital: 'Grenoble_Province', total: 5 });
  assert.deepEqual(check(winConditions, result)[0].campaigns, ['Long', 'Short']);
  const updated = update({ settlements, relationships, winConditions });
  assert.equal(updated.dauphine.takeRegions, 25);
  assert.equal(updated.dauphine.short.takeRegions, 15);
  assert.deepEqual(updated.dauphine.holdRegions, ['Grenoble_Province']);
  assert.deepEqual(check(updated, result).find(row => row.faction === 'dauphine').campaigns, []);
});

test('Both dependency types count in the correct direction; grandchildren and allies do not', () => {
  const result = counts({ settlements, relationships: [...relationships, relation('escartons', 'allied_to', 'france')] });
  assert.deepEqual(result.get('france'), { owned: 2, clients: 1, protectorates: 1, capital: 'Troyes_Province', total: 4 });
  assert.equal(result.get('escartons').total, 4, 'No overlord territory added to the subject');
  assert.equal(result.get('genoa').total, 2);
});

test('Repeated relations, targets, self-links and settlement rows cannot inflate the count', () => {
  const result = counts({ settlements: [...settlements, settlements[0], settlements[1]],
    relationships: [...relationships, relation('escartons', 'protectorate_of', 'dauphine', 'dauphine'),
      relation('escartons', 'client_of', 'dauphine'), relation('dauphine', 'client_of', 'dauphine')] });
  assert.equal(result.get('dauphine').total, 5);
  assert.equal(result.get('dauphine').clients, 0);
});

test('Disabling the checkbox restores owned-only targets while retaining the breakdown', () => {
  const options = { settlements, relationships, includeDependents: false };
  assert.equal(counts(options).get('dauphine').total, 1);
  assert.equal(counts(options).get('dauphine').protectorates, 4);
  const result = update(options);
  assert.equal(result.dauphine.takeRegions, 5);
  assert.equal(result.dauphine.short.takeRegions, 3);
});

test('Ownership transfers and changed or removed diplomacy immediately change the baseline', () => {
  const transferred = settlements.map(s => s.region === 'Oulx_Province' ? { ...s, faction: 'france' } : s);
  assert.equal(counts({ settlements: transferred, relationships }).get('dauphine').total, 4);
  assert.equal(counts({ settlements, relationships: relationships.filter(r => r.faction !== 'escartons') }).get('dauphine').total, 1);
  const changed = relationships.map(r => r.faction === 'escartons' ? { ...r, targets: ['france'] } : r);
  assert.equal(counts({ settlements, relationships: changed }).get('france').total, 8);
});

test('Cycles remain bounded; missing subjects and non-settlement items add nothing', () => {
  const result = counts({ settlements: [...settlements, { category: 'character', faction: 'dauphine', region: 'Fake' }],
    relationships: [...relationships, relation('dauphine', 'protectorate_of', 'escartons'), relation('missing', 'client_of', 'dauphine')] });
  assert.equal(result.get('dauphine').total, 5);
  assert.equal(result.get('escartons').total, 5);
});

test('Landless suzerains do not acquire a subject capital; inputs and outlive rules are preserved', () => {
  const original = structuredClone(winConditions);
  const result = update({ winConditions, settlements, relationships: [...relationships, relation('escartons', 'client_of', 'landless')],
    factionNames: ['landless'], longMultiplier: 8, shortMultiplier: 2 });
  assert.equal(result.landless.takeRegions, 32);
  assert.deepEqual(result.landless.holdRegions, []);
  assert.equal(result.dauphine.takeRegions, 40);
  assert.equal(result.dauphine.short.takeRegions, 10);
  assert.deepEqual(winConditions, original);
  assert.deepEqual(parseWinConditions(serializeWinConditions(result)), result);
});

test('Imported descr_strat diplomacy feeds the same count without reversing the relationship', () => {
  const data = parseDescrStrat('campaign imperial_campaign\nfaction_relationships escartons, protectorate_of dauphine\nfaction_relationships dauphine, client_of france\n');
  assert.equal(counts({ settlements, relationships: data.factionRelationships }).get('dauphine').total, 5);
});

test('Threshold checks include equality and zero but do not claim other victory conditions are satisfied', () => {
  const result = counts({ settlements, relationships });
  const rules = { dauphine: { takeRegions: 5, holdRegions: ['Not_owned'], outlive: ['france'], short: { takeRegions: 6 } },
    landless: { takeRegions: 0, short: {} } };
  assert.deepEqual(check(rules, result).map(r => r.campaigns), [['Long'], ['Long']]);
});
