// Canonical presentation-only glyph contract, embedded into Zone and Brain.
// A caller has already selected the exact entity from its own admitted scope.
// No discovery, authorization, state interpretation or control is performed.
const PS_ENTITY_GLYPHS=Object.freeze({
  device:'◇',sensor:'◉',temperature:'🌡︎',humidity:'💧︎',illuminance:'☀',coverage:'◐',
  power:'⚡︎',energy:'▤',carbon_dioxide:'CO₂',presence:'◎',opening:'▯',
  light:'💡︎',switch:'⏻',outlet:'🔌︎',media:'🔊︎',camera:'📷︎',fan:'🌀︎',climate:'🌡︎',vacuum:'🧹︎',cover:'▥',
});
function psEntityGlyph(entity,sample,expectedUnit=null,expectedKind=null){
  if(typeof entity!=='string'||!/^[a-z0-9_]+\.[a-z0-9_]+$/.test(entity))return 'device';
  const domain=entity.split('.')[0],a=sample?.attributes;
  const sensor=domain==='sensor'||domain==='binary_sensor';
  if(sample?.entity_id!==undefined&&sample.entity_id!==entity)return sensor?'sensor':'device';
  if(sensor){
    if(!a||a.restored||a.assumed_state)return 'sensor';
    if(domain==='binary_sensor')return ['motion','occupancy','presence'].includes(a.device_class)?'presence':
      ['door','garage_door','window','opening'].includes(a.device_class)?'opening':'sensor';
    const kind=a.device_class,unit=a.unit_of_measurement;
    if(typeof expectedUnit==='string'&&expectedUnit!==unit)return 'sensor';
    if(expectedKind==='coverage'&&!kind&&unit==='%')return 'coverage';
    if(expectedKind&&kind!==expectedKind)return 'sensor';
    const units={temperature:['°C','°F'],humidity:['%'],illuminance:['lx','lux'],power:['W','kW'],
      energy:['Wh','kWh'],carbon_dioxide:['ppm']};
    return Object.hasOwn(units,kind)&&units[kind].includes(unit)?kind:'sensor';
  }
  if(domain==='switch')return sample?.entity_id===entity&&['on','off'].includes(sample.state)&&
    !a?.restored&&!a?.assumed_state&&a?.device_class==='outlet'?'outlet':'switch';
  return ({light:'light',media_player:'media',camera:'camera',fan:'fan',climate:'climate',vacuum:'vacuum',cover:'cover'})[domain]??'device';
}
function psSetEntityGlyph(node,kind){
  const key=Object.hasOwn(PS_ENTITY_GLYPHS,kind)?kind:'device',symbol=PS_ENTITY_GLYPHS[key];
  if(node.dataset.psEntityGlyph!==key)node.dataset.psEntityGlyph=key;
  if(node.dataset.psGlyphSymbol!==symbol)node.dataset.psGlyphSymbol=symbol;
}
// Observed values only; no inferred position or capability from state/class.
function psCoverReport(row,sample){
  const a=sample?.attributes;
  if(!row||sample?.entity_id!==row.entity||a?.device_class!==row.kind||
    !['blind','curtain','shade','shutter'].includes(row.kind)||a.restored||a.assumed_state||
    !['open','closed','opening','closing'].includes(sample.state))return '';
  const text={open:'Offen',closed:'Geschlossen',opening:'Öffnet',closing:'Schließt'}[sample.state];
  return text+(Number.isInteger(a.current_position)&&a.current_position>=0&&a.current_position<=100?' · '+a.current_position+' %':'');
}
function psCoverRows(rows){
  if(!Array.isArray(rows)||rows.length>32)return [];
  return rows.filter(row=>row&&/^cover\.[a-z0-9_]{1,128}$/.test(row.entity??'')&&typeof row.name==='string'&&
    ['blind','curtain','shade','shutter'].includes(row.kind)&&typeof row.revision==='string'&&/^[a-f0-9]{64}$/.test(row.revision)&&
    rows.filter(other=>other?.entity===row.entity).length===1);
}

// A timeline is admissible only for a currently readable exact unitless
// binary report of the reviewed classes. Labels never infer a person.
function psBinaryHistoryKind(entity,sample,unit){
  const a=sample?.attributes;
  if(!/^binary_sensor\.[a-z0-9_]{1,128}$/.test(entity??'')||unit!==null||
    sample?.entity_id!==entity||!['on','off'].includes(sample.state)||
    !a||a.restored||a.assumed_state||a.unit_of_measurement!=null||
    !['motion','occupancy','presence'].includes(a.device_class))return null;
  return a.device_class;
}
// Strict bounded projection of the existing manually labelled helper; this
// only identifies the scope and optional current binding, never a grant.
function psManualLighting(raw){
  if(!raw||!/^input_boolean\.[a-z0-9_]{1,128}$/.test(raw.helper??'')||!Array.isArray(raw.targets)||!raw.targets.length||raw.targets.length>128||
    raw.targets.some(id=>typeof id!=='string'||!/^light\.[a-z0-9_]{1,128}$/.test(id))||new Set(raw.targets).size!==raw.targets.length)return null;
  const c=raw.control;
  const control=c&&/^[a-f0-9]{64}$/.test(c.revision??'')&&['on','off'].includes(c.value)&&typeof c.reported==='string'&&c.reported.length<=64&&
    Number.isFinite(Date.parse(c.reported))?{revision:c.revision,value:c.value,reported:c.reported}:null;
  return {helper:raw.helper,targets:[...raw.targets].sort(),control};
}
function psManualValue(mapping,sample){
  return sample?.entity_id===mapping?.helper&&['on','off'].includes(sample.state)&&!sample.attributes?.restored&&!sample.attributes?.assumed_state?sample.state:null;
}
