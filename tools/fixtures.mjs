import {readFileSync} from 'node:fs';
export const names=['clean','close','graze','hit','recovery','unbraked'];
export function fixtureFor(name) {
  const load=type=>JSON.parse(readFileSync(new URL('../tests/fixtures/bend/'+name+'-'+type+'.json',import.meta.url)));
  const {hz,tape}=load('inputs'),trace=load('samples');
  if(hz!==120||trace.hz!==120)throw Error('Unexpected timing');
  return {tape,...trace};
}
