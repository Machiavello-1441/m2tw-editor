import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bundle = await build({
  absWorkingDir: root, stdin: { resolveDir: root, contents: `
    export { parseDescrStrat, serializeDescrStrat } from './src/components/map/stratParser';
  ` }, bundle: true, write: false, format: 'esm', platform: 'node',
  alias: { '@': path.join(root, 'src') }, logLevel: 'silent',
});
const { parseDescrStrat, serializeDescrStrat } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

const RAW = `campaign\t\timperial_campaign
start_date\t1080 summer
end_date\t1530 winter
timescale\t0.5

resource\tiron,\t120,\t130
resource\ttimber,\t140,\t150

faction england, balanced smith
ai_label\tdefault
denari\t5000
denari_kings_purse\t500

character\tHenry, named character, male, leader, age 40, x 100, y 100
traits Factionleader 1

region London_Province
farming_level 0
famine_threat 0
fort 150 160

region York_Province
farming_level 0
famine_threat 0
;;; Northern keep
fort 200 210
watchtower 210 220
`;

test('deleted resources and forts disappear from the rewritten file', () => {
  const parsed = parseDescrStrat(RAW);
  const iron = parsed.items.find(i => i.category === 'resource' && i.type === 'iron');
  const keepFort = parsed.items.find(i => i.category === 'fortification' && i.type === 'fort' && i.x === 150);
  const goneFort = parsed.items.find(i => i.category === 'fortification' && i.type === 'fort' && i.x === 200);
  assert.ok(iron && keepFort && goneFort);

  const overlayItems = parsed.items.filter(i => i.id !== iron.id && i.id !== goneFort.id);
  const text = serializeDescrStrat({ ...parsed, removedItems: [iron, goneFort] }, overlayItems, {});
  const reparsed = parseDescrStrat(text);

  const resTypes = reparsed.items.filter(i => i.category === 'resource').map(i => i.type);
  assert.deepEqual(resTypes, ['timber']);
  const fortXs = reparsed.items.filter(i => i.category === 'fortification').map(i => `${i.type}:${i.x}`);
  assert.deepEqual(fortXs.sort(), ['fort:150', 'watchtower:210'].sort());
  assert.ok(!text.includes('Northern keep'), 'fort comment line removed');
  assert.ok(/watchtower\s+210\s+220/.test(text), 'neighbouring watchtower kept');
  assert.ok(text.includes('character\tHenry'), 'characters untouched');
});

test('no removedItems leaves the file as before', () => {
  const parsed = parseDescrStrat(RAW);
  const text = serializeDescrStrat({ ...parsed }, parsed.items, {});
  assert.equal(parseDescrStrat(text).items.length, parsed.items.length);
});