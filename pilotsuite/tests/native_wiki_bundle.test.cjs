'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {test}=require('node:test');
const root=path.resolve(__dirname,'../..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');

test('native companion carries the canonical project Wiki and edition only',()=>{
  const bundle=JSON.parse(read('custom_components/pilotsuite_single_action/project_wiki.json'));
  assert.equal(bundle.html,read('pilotsuite/pilotsuite/web/project-wiki.html'));
  const edition=read('pilotsuite/pilotsuite/workspace_api.py').match(/^PROJECT_WIKI_TARGET = "([^"]+)"$/m)[1];
  assert.equal(bundle.edition,edition);
  assert.doesNotMatch(bundle.html,/<(?:script|iframe|img|object)\b/i);
});
