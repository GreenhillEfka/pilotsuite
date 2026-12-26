'use strict';
const assert=require('node:assert/strict');
// Actual dense rendering has an exact configured list and a separately
// projected set of SVG segments. Read only the current existing DOM/CSS.
// Derive the expected set from the marker coordinates, not from path count.
async function assertDenseRelationGeometry(scope,map){
  const logical=await scope.locator('[data-brain-coverage-relation-list] li[data-brain-coverage-from]').evaluateAll(rows=>rows.map(row=>[row.dataset.brainCoverageFrom,row.dataset.brainCoverageTo]));
  const frame=await map.evaluate(el=>({
    pins:[...el.querySelectorAll('.brain-region[data-brain-key]')].map(pin=>[pin.dataset.brainKey,parseFloat(pin.style.left),parseFloat(pin.style.top)]),
    drawn:[...el.querySelectorAll('path.brain-rule-association')].map(line=>({pair:[line.dataset.brainEdgeFrom,line.dataset.brainEdgeTo],d:line.getAttribute('d')}))
  }));
  const note=await scope.locator('[data-brain-coverage-links]').textContent(),match=note.match(/^(\d+) bekannte konfigurierte Verbindungen · (\d+) in dieser Perspektive eingezeichnet · (\d+) weitere/);
  assert(match,note);const [known,painted,other]=match.slice(1).map(Number);
  assert.equal(logical.length,known,'exact logical configured roster');assert(known<=128);
  assert.equal(new Set(logical.map(pair=>JSON.stringify(pair))).size,known,'logical unique directed pairs');
  const byKey=new Map(frame.pins.map(([id,x,y])=>[id,{x,y}]));assert.equal(byKey.size,frame.pins.length);
  const expected=new Map();for(const pair of logical){
    const from=byKey.get(pair[0]),to=byKey.get(pair[1]);assert(from&&to&&[from.x,from.y,to.x,to.y].every(Number.isFinite),'both admitted CSS marker coordinates must be finite');
    const span=Math.hypot(to.x-from.x,to.y-from.y);
    // CSSOM may round coordinates; do not silently forgive an ambiguous
    // threshold. The source regression separately tests the exact 5px case.
    assert(Math.abs(span-5)>.01,'fixture pair too near the projection threshold for independent CSSOM proof');
    if(span>=5)expected.set(JSON.stringify(pair),[from.x,from.y,to.x,to.y]);
  }
  assert.equal(frame.drawn.length,painted,'displayed projected count equals actual nonempty SVG paths');
  assert.equal(frame.drawn.length,expected.size,'every independently drawable directed association is represented');
  const seen=new Set();for(const line of frame.drawn){
    const key=JSON.stringify(line.pair),coords=expected.get(key);assert(coords&&!seen.has(key),'exact drawn pair is unique in expected projection');seen.add(key);
    const raw=line.d?.match(/^M([^ ]+) ([^ ]+) L([^ ]+) ([^ ]+)$/);assert(raw,'only exact nondegenerate line geometry is credited');
    assert(raw.slice(1).map(Number).every((v,i)=>Number.isFinite(v)&&Math.abs(v-coords[i])<=.01),'geometry corresponds to exact existing projected markers');
  }
  return {known,painted,other};
}
module.exports={assertDenseRelationGeometry};
