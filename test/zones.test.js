import test from 'node:test';
import assert from 'node:assert/strict';
import { inZone, fromZone } from '../public/js/zones.js';
const t = Date.parse('2026-12-28T06:57:00Z');
test('Havana is one hour ahead of Washington in winter 2026-27', () => {
  assert.equal(inZone(t, 'America/Havana').time, '02:57'); assert.equal(inZone(t, 'America/New_York').time, '01:57'); assert.equal(inZone(t, 'UTC').time, '06:57');
  assert.equal(inZone(t, 'America/Havana').weekday, 'Monday');
});
test('Havana follows normal data outside the exception', () => { assert.equal(inZone(Date.parse('2026-01-15T12:00:00Z'), 'America/Havana').time, '07:00'); assert.equal(inZone(Date.parse('2026-07-15T12:00:00Z'), 'America/Havana').time, '08:00'); });
test('wall time converts back', () => { assert.equal(fromZone('2026-12-28', '02:57', 'America/Havana'), t); assert.equal(fromZone('2026-12-28', '01:57', 'America/New_York'), t); assert.equal(fromZone('2026-12-28', '12:27', 'Asia/Kolkata'), t); });
