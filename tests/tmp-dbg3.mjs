import { build } from 'esbuild';
import path from 'node:path';
const root = '/app';
const bundle = await build({ absWorkingDir: root, stdin: { resolveDir: root, contents: `
  export { parseDescrStrat } from './src/components/map/stratParser';
` }, bundle: true, write: false, format: 'esm', platform: 'node', alias: { '@': path.join(root, 'src') }, logLevel: 'silent' });
const { parseDescrStrat } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const RAW = `campaign\t\timperial_campaign
start_date\t1080 summer

faction\tslave, balanced smith
ai_label\tdefault
denari\t5000
denari_kings_purse\t500

character\tSubodai, named character, male, age 30, x 100, y 100
traits Factionleader 1

resource\tgold,\t120,\t130
resource\ttimber,\t140,\t150
end

faction\tengland, balanced smith
ai_label\tdefault
denari\t5000
end

region London_Province
farming_level 0
fort 150 160
`;
const p = parseDescrStrat(RAW);
console.log(p.items.map(i => `${i.category}/${i.type||''}@${i.x},${i.y}#${i._lineNum}`).join('\n'));
