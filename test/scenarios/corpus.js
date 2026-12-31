// Test corpus for the scenario checks. Events, outlets, dates and links come from research done on 31 Dec 2026.
// Headlines are CONSTRUCTED paraphrases for testing. They are not quotations.
const A = (outlet, site, time, title, url) => ({ outlet, site, time, title, url: url || `${site}/story/${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60)}` });
export const CORPUS = [
  // 1. Strike on Havana
  A('Breaking Defense', 'https://breakingdefense.com', '2026-12-28T17:00:00Z', 'F-35 fighters and small diameter bombs: how the US said it struck Havana shipyard in Cuba'),
  A('The War Zone', 'https://www.twz.com', '2026-12-28T12:00:00Z', 'US strikes Havana shipyard in Cuba: everything we know'),
  A('CBS News', 'https://www.cbsnews.com', '2026-12-28T08:10:00Z', 'US military strikes Havana naval shipyard, Pentagon confirms'),
  A('CNBC', 'https://www.cnbc.com', '2026-12-28T11:00:00Z', 'Trump says US strike on Havana shipyard destroyed Cuba drone and missile program'),
  A('14ymedio', 'https://www.14ymedio.com', '2026-12-28T09:30:00Z', 'Ataque de EE UU contra el astillero de Casablanca en La Habana deja un herido'),
  A('Granma', 'https://www.granma.cu', '2026-12-28T10:00:00Z', 'Díaz-Canel denuncia ataque de Estados Unidos contra astillero en La Habana: un herido'),
  A('Cubadebate', 'http://www.cubadebate.cu', '2026-12-28T10:20:00Z', 'Denuncia Díaz-Canel ataque de Estados Unidos contra astillero en La Habana, un herido'),
  A('PBS', 'https://www.pbs.org', '2026-12-28T21:00:00Z', 'In Havana neighborhood, doors are pocked by shrapnel after US strike on shipyard'),
  // 2. Fake videos
  A('Snopes', 'https://www.snopes.com', '2026-12-28T20:00:00Z', 'Video of fiery street does not show Havana after US strike on Cuba'),
  A('Yahoo', 'https://www.yahoo.com', '2026-12-29T03:00:00Z', 'Serbia factory blast footage misrepresented as US strike on Cuba, AFP fact check finds'),
  A('NewsGuard Reality Check', 'https://www.newsguardrealitycheck.com', '2026-12-29T15:00:00Z', 'Fake footage exaggerates Cuban strikes: AI video of Havana crowd is false'),
  // 3. CIA drones: two origins, many reprints
  A('CNN', 'https://www.cnn.com', '2026-12-30T20:00:00Z', 'CIA assessed Cuban-made drones could not reach US mainland, sources say'),
  A('CBS News', 'https://www.cbsnews.com', '2026-12-30T22:30:00Z', 'CIA found Cuba-made drones could not reach the U.S. mainland, U.S. officials say'),
  ...['The Hill|https://thehill.com', 'Press TV|https://www.presstv.ir', 'Newsweek|https://www.newsweek.com', 'MSN|https://www.msn.com', 'Local 10|https://www.local10.example', 'The Independent|https://www.independent.co.uk', 'Devdiscourse|https://www.devdiscourse.com'].map((s, i) => { const [o, u] = s.split('|'); return A(o, u, `2026-12-31T0${i + 1}:00:00Z`, `CIA assessed Cuban-made drones could not reach US mainland, CNN reports`); }),
  // 4. Diplomats and travel
  A('NBC Miami', 'https://www.nbcmiami.com', '2026-12-28T18:00:00Z', 'Cuba orders US diplomats to leave as it severs remaining ties'),
  A('Townhall', 'https://townhall.com', '2026-12-29T18:00:00Z', 'No deadline provided for US diplomats to leave Cuba, State Department says'),
  A('TASS', 'https://tass.com', '2026-12-29T12:00:00Z', 'US diplomats have up to 96 hours to leave Cuba, officials say'),
  // 5. Power
  A('Cubadebate', 'http://www.cubadebate.cu', '2026-12-31T11:00:00Z', 'La UNE pronostica una afectación de 850 MW para el horario pico de este 31 de diciembre'),
  A('Al Jazeera', 'https://www.aljazeera.com', '2026-09-19T10:00:00Z', 'Cuba works to restore power after another major nationwide blackout'),
  A('CiberCuba', 'https://www.cibercuba.com', '2026-09-18T20:00:00Z', 'Colapso total del sistema eléctrico: apagón nacional en Cuba por fallo de dos líneas'),
  // 6. Grace
  A('Dominican Today', 'https://dominicantoday.com', '2026-12-27T14:00:00Z', 'Dominican Republic seizes 70,200 gallons of Cuba-bound diesel from MV Grace at Haina'),
  A('ABC News', 'https://abcnews.go.com', '2026-12-27T01:00:00Z', 'Dominican Republic seizes 70,000 gallons of diesel on ship headed to Cuba (AP)'),
  // 7. Java quake and its earlier twin
  A('The Star', 'https://www.thestar.com.my', '2026-12-31T06:00:00Z', 'Magnitude 6.1 earthquake strikes off Java island, Indonesia'),
  A('The Sun Malaysia', 'https://thesun.my', '2026-12-31T07:00:00Z', 'Magnitude 6.0 earthquake strikes off Indonesia Java island, no tsunami'),
  A('Fact Crescendo', 'https://srilanka.factcrescendo.com', '2026-12-18T12:00:00Z', 'Savu Sea earthquake in Indonesia: no tsunami threat to Sri Lanka'),
  // 9. CFTC ruling and the superseded one
  A('Markets Media', 'https://www.marketsmedia.com', '2026-12-30T15:00:00Z', 'Court blocks CFTC approval of single-stock perpetual futures with preliminary injunction'),
  A('Cointelegraph', 'https://cointelegraph.com', '2026-12-30T10:00:00Z', 'US judge blocks CFTC approval of stock perpetual futures at Coinbase, Bitnomial and Kalshi'),
  A('DeFi Rate', 'https://defirate.com', '2026-11-04T10:00:00Z', 'Stock perpetual futures survive first legal challenge as court denies emergency injunction against CFTC'),
  // 10. LA quake clip
  A('CNN', 'https://www.cnn.com', '2026-11-28T20:00:00Z', 'Videos capture magnitude 5.0 earthquake across Los Angeles area'),
  A('Yahoo', 'https://www.yahoo.com', '2026-12-02T20:00:00Z', 'Old video from Taipei misrepresented as Los Angeles earthquake (AFP)'),
  A('AFP Fact Check', 'https://factcheck.afp.com', '2026-12-02T19:00:00Z', 'Old video from Taipei misrepresented as Los Angeles earthquake'),
  A('Full Fact', 'https://fullfact.org', '2026-12-03T12:00:00Z', 'Clip of swaying Los Angeles earthquake tower is miscaptioned and shows Taipei'),
  // Noise
  A('Travel Weekly', 'https://www.travelweekly.com', '2026-12-15T12:00:00Z', 'Best Caribbean beaches for winter 2027'),
  A('Hypothetical Hurricanes', 'https://hypotheticalhurricanes.fandom.com', '2026-10-02T12:00:00Z', 'Hurricane devastates Cuba in 2026 season'),
];
