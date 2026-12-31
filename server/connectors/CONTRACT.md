# Connector contract

Each file in this folder default-exports an array of connectors. `index.js` loads them all.

```js
import { defineKey } from '../config.js';
import { makeItem } from '../item.js';
import { HOST_PACING, SourceError } from '../fetcher.js';
HOST_PACING['api.example.org'] = 1000;            // ms between calls, from the source's documented limit
defineKey('EXAMPLE_KEY', { label: 'Example', signup: 'https://…', gives: 'what it unlocks, in a few words' });

export default [{
  id: 'example', name: 'Example agency', group: 'hazard',
  about:  'What question it answers (one short sentence, plain words).',
  caveat: 'Its most important accuracy limit (one short sentence).',
  homepage: 'https://…', hosts: ['api.example.org'],
  keys: ['EXAMPLE_KEY'],                          // required keys; the engine reports "needs key" if missing
  accepts: ['topic', 'place'],                    // query types it can answer in Investigate (see entity.js TYPES)
  async search(q, ctx) { … return { items, note, total } },
  async panel(desk, ctx) { … return { items, note } },     // optional: situation-board panel
  panelTitle: '…', panelTtl: 300,
  async layer(bbox, ctx) { … return { items } },           // optional: map layer; bbox = [west, south, east, north]
  layerTitle: '…',
}];
```

`group` is one of: news, social, official, law, sanctions, company, people, hazard, outage, cyber, infra, air, sea, conflict, reference, market, factcheck, archive.

`q`: `{ raw, text, type, ids, spanHours, desk, place }`
- `ids` per type: domain, url, ip, asn, cve, imo, mmsi, name, hex, reg, callsign, wallet, lei, docket, lat, lon
- `place` (when type is `place`, or the text names one): `{ name, lat, lon, bbox:[w,s,e,n], country:'CU' }` or null
- `variants`: search wordings to run, `[{lang:null,text}, {lang:'es',text}]`. News and social connectors must run every variant (in parallel, within the source's pacing), merge the results, and say in `note` if one of them failed
- `desk`: the active situation desk (see `../desks.js`): `{ id, name, query, bbox, countries:['CU'], feeds, … }`

`ctx`: `{ get, getText, getJSON, getXML, getFeed, getKey, settings, signal }`. Always pass `signal: ctx.signal`.
Fetch options: `ttl` (s), `persist` (disk cache for large lists), `timeout` (ms), `staleFor` (s), `headers`, `method`, `body`, `maxBytes`, `okStatuses`.
Every fetch result has `fetchedAt` and `stale`; pass that result as the third argument of `makeItem(connector, fields, result)`.

`makeItem` fields: `kind` (article, social, official, factcheck, event, alert, record, match, aircraft, vessel, infra, metric, reference), `title`, `summary`, `url`, `key` (stable id if no url), `time`, `timeKind` (published, indexed, observed, updated, issued, occurred, filed, listed, posted, effective, captured), `dateOnly`, `outletName`, `outletUrl`, `author`, `lang`, `lat`, `lon`, `approx` (text, if the location is only approximate), `severity` (info, notice, warning, critical), `score` (0–1, for name matches), `facts` ([label, value] pairs), `caution` (per-item accuracy warning), `links` ([{label,url}]), `series` (a stable name for a chain where a newer entry replaces older ones, such as `embassy-alert:CU` or `usgs:us7000abcd`; older entries are then marked superseded).

`search` and `panel` may also return `extra: { chart: { title, from, to, series: [{ id, name, unit, usual, points: [[ISO time, number or null]] }] } }`. The page draws one small line chart per series. `null` is a missing reading and stays a gap.

## Rules
1. Never invent or infer a value. Missing in the source → omit it. Use the correct `timeKind`; an index time is not a publication time.
2. Never swallow an error into an empty list. Let `SourceError` propagate, or throw `new SourceError(plain message, kind)`. "No results" and "source failed" must stay distinguishable. If only part failed, return items plus a `note` that says so.
3. Validate the reply shape: if the expected top-level field is missing, throw `SourceError('…', 'bad-data')`.
4. State limits in `note` (for example "Showing 50 of 1,204"; "Covers the last 90 days only").
5. Name matching is never proof of identity: `kind:'match'`, a `score`, and a `caution` that names what to compare (birth date, IMO number…).
6. Text is plain; no HTML. `item.js` cleans it.
7. Do not send user details anywhere. If a source demands a contact email, require the `CONTACT_EMAIL` setting (`keys: ['CONTACT_EMAIL']`), which the user fills in knowingly.
8. Parsing goes in small exported pure functions (`export function parseX(json) …`) so tests can run on fixtures without network.
