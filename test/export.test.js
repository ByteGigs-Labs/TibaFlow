import assert from 'node:assert/strict';
import { it } from 'node:test';
import { toCsv } from '../src/ui/format.js';

it('neutralises spreadsheet formulas and escapes CSV in waybill exports', () => {
  assert.equal(toCsv([['=HYPERLINK("x")', '+1', 'Rhamu, Mandera', 42]]), `"'=HYPERLINK(""x"")",'+1,"Rhamu, Mandera",42`);
});
