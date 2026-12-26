'use strict';
// Inspect the exact existing constructible stylesheet source. Actual
// computed styles and proof lifecycle are exercised separately in WebKit.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/native_brain.js'),'utf8');
test('current path zone marker and exact mapped rule badge share one motion-preference scoped pulse',()=>{
 const selector='.brain-panel .brain-region[data-overview-current-path],\n      .brain-panel .brain-region[data-node-type="rule"]:has(>.brain-live-path-number,>.brain-rule-node-caption>.brain-live-path-number)';
 const pulse=src.indexOf('animation:ps-brain-current-proof-pulse 1.8s ease-in-out infinite');
 assert(pulse>=0,'current verified overview and mapped rule markers must pulse');
 const segment=src.slice(src.lastIndexOf('@media(prefers-reduced-motion:no-preference)',pulse),pulse);
 assert(segment.includes(selector));
 assert.match(src,/@keyframes ps-brain-current-proof-pulse\{0%,100%\{outline-offset:3px\}50%\{outline-offset:6px\}\}/u);
 assert.equal((src.match(/animation:ps-brain-current-proof-pulse/g)||[]).length,1,'no timer-only/historical/unknown selector');
 assert.match(src,/\[data-overview-current-path\][^\{]*\{outline:2px solid var\(--primary-color,#008fa0\);outline-offset:3px\}/u);
});
