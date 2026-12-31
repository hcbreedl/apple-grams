// Built-in desks. Feed addresses come from feedlist.js so they are maintained in one place.
import { CUBA_FEEDS } from './feedlist.js';

export const BUILTIN_DESKS = [
  {
    id: 'cuba-us', name: 'Cuba and the US', query: 'Cuba United States', about: 'The US strike on Havana, sanctions, fuel, power, diplomacy and migration, read from every side.',
    bbox: [-85.5, 18.8, -73.5, 25.8], countries: ['CU'], match: ['cuba', 'cuban', 'havana', 'habana', 'guantanamo', 'diaz-canel', 'gaesa'], point: { lat: 23.1452, lon: -82.3385, zone: 'America/Havana' },
    clocks: [['America/Havana', 'Havana'], ['America/New_York', 'Washington']], feeds: CUBA_FEEDS,
    searches: ['Havana shipyard strike casualties', 'US embassy Havana security alert', 'Cuba power grid blackout', 'Cuba sanctions GAESA', 'Cuba fuel tanker seized', 'Cuba war powers vote', 'fake video Cuba strike', 'Cuba deportation flights'],
  },
  { id: 'world', name: 'World', query: '', about: 'Major hazards, alerts and leading stories everywhere.', bbox: null, countries: [], feeds: [], searches: [], clocks: [['America/New_York', 'Washington']] },
  { id: 'us', name: 'US government and courts', query: 'White House Congress Supreme Court', about: 'Rules, orders, rulings and alerts in the United States.', bbox: [-125, 24, -66.5, 49.5], countries: ['US'], match: ['white house', 'congress', 'senate', 'supreme court', 'federal', 'president', 'judge', 'executive order', 'pentagon'], feeds: [], searches: ['executive order', 'preliminary injunction', 'Supreme Court ruling', 'government shutdown'], clocks: [['America/New_York', 'Washington']] },
  { id: 'cyber', name: 'Cyber and outages', query: 'cyberattack outage', about: 'Exploited flaws, breaches and internet or power outages.', bbox: null, countries: [], match: ['cyber', 'hack', 'ransomware', 'outage', 'breach', 'vulnerability', 'malware', 'zero-day'], feeds: [{ name: 'BleepingComputer', url: 'https://www.bleepingcomputer.com/feed/' }, { name: 'The Record', url: 'https://therecord.media/feed' }, { name: 'Krebs on Security', url: 'https://krebsonsecurity.com/feed/' }, { name: 'SecurityWeek', url: 'https://www.securityweek.com/feed/' }], searches: ['ransomware attack hospital', 'zero-day exploited', 'internet outage'], clocks: [['America/New_York', 'Washington']] },
];
