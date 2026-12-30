/**
 * Ordinary formatter-value correspondence only.
 * Compare the already admitted canonical W02 report with its exact original
 * retained Stock member before passing that original object to the existing
 * formatter. Missing optional fields correspond to canonical null. Never
 * parse State, admit a number, choose a report or create a substitute value.
 */
const field=(x,k)=>Object.hasOwn(x,k)?x[k]:undefined;
const suppliedOrNull=value=>value===undefined?null:value;

export function stockReportValueCorresponds(member,r){
  return !!(member&&r&&Object.is(r.state,member.state)&&
    Object.is(r.numeric,suppliedOrNull(field(member,'numeric')))&&
    Object.is(r.unit,suppliedOrNull(field(member,'unit')))&&
    Object.is(r.brightnessPct,suppliedOrNull(field(member,'brightnessPct'))));
}
