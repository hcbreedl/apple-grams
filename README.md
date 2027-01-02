# Situation Desk

A private dashboard for checking breaking news. Type a claim, name, ship, aircraft, website, CVE or place, and it asks dozens of public sources at once, groups the reports, and shows who is really behind each one.

It runs on your computer. Nothing is uploaded except the searches themselves, which go to the sources you query.

## Start it

1. Install the LTS version of [Node.js](https://nodejs.org) (20.11 or newer).
2. Download this folder.
3. Mac: double-click `start.command`. Windows: double-click `start.bat`. Or run `npm install --omit=dev`, then `npm start`.

It opens at <http://localhost:4747>. Keep the terminal window open while you use it.

If a Mac refuses to open `start.command`, open System Settings, then Privacy & Security, and choose Open Anyway.

Starting it twice is safe: the second start opens the copy that is already running.

**First run:** `npm run check:sources` asks every source one real question and lists any that do not answer.

## What each page does

| Page | Use it to |
|---|---|
| Board | See the leading stories, alerts and hazards for one situation (a "desk"). Copy a desk in Settings to choose its panels |
| Investigate | Check one thing across every relevant source |
| Map | See hazards, aircraft and other layers, daily satellite pictures and night lights |
| Verify | Check a web page, photo, video, shadow or time |
| Cases | Keep evidence with notes, and export it as a document |
| Watches | Repeat a search in the background and flag new results |
| Sources | See what each source covers, its limits and whether it is working |
| Settings | Add free keys, make desks, choose the AI model |

## How to read a result

- **Separate newsroom origins** is the number that matters. Forty copies of one wire story count as one.
- **Independently reported** means at least three separate newsrooms, two of them known for their own reporting. It does not mean "true".
- **Partly corroborated** means two newsrooms, or several small ones whose own sourcing is unknown.
- “…: report” and “reportedly” pass on someone else’s report, so they are not counted as separate confirmation.
- For questions such as “X killed”, only statements that it happened count: not attempts, questions or “may have”. Check the dates shown under **What they say**.
- **Includes a denial** means the headline makes a claim and at least one report in the group denies it or rules it out. "Denied or ruled out" at the top of the page quotes those reports.
- **Similar reports elsewhere** means the same event may be covered under another heading on the page.
- **Not in any report** lists words from your question that no report contains. That part of the claim may be wrong.
- **One side only** means state media, government-funded or campaign outlets alone carry it.
- **Possibly the same event** lists reports that look related but are not counted, because headlines alone could not settle it.
- **Failed** is never the same as **nothing found**. A source that failed was not checked.
- Times are UTC. "Published", "occurred" and "first indexed" are kept apart.

The labels come from fixed rules applied to headlines and summaries. They can group stories wrongly. Open the sources before relying on anything.

## Free keys

Most sources need no key. The rest say "needs a key" until you add one. Settings lists what each key adds and where to get it. Keys are stored in `data/` on your computer and never shown again.

## Your saved work

Cases, desks and watches are files in `data/`. Copy that folder to back them up. The last version of each file is kept beside it, so a damaged file is restored and you are told. Notes are also held in the browser until they are saved.

## AI briefs (optional)

Run `ant auth login`, or paste a Claude API key in Settings. The [ant command-line tool](https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart) installs separately. Each brief is billed to your Claude Console account.

A brief may only use the evidence on the page. Every point must cite it, citations are checked, and a point resting on a single origin is moved to "claimed".

## Limits

- Live ship positions near Cuba are patchy, and free ship tracking is shrinking. Aircraft and ships can switch their signals off.
- There is no public live feed of Cuba's power grid. The dashboard uses internet signals, night lights and Cuban reports instead.
- X, TikTok, Facebook and most of Reddit have no free search feed. Investigate gives you ready-made links instead.
- A name match on a sanctions list or in court records is a lead, not an identification.
- Publishers and agencies change their feeds without notice. `npm run check:sources` shows what broke.

## For maintenance

```
npm test                    # unit, scenario and server tests, no internet needed
npm run check:sources       # live check of every source
node dev/mock/start.js      # the interface on made-up data
```

New sources go in `server/connectors/`; `CONTRACT.md` there explains how.

## Credits and licences

- Country names, codes and centres: [world-countries](https://github.com/mledoze/countries), Open Database License (ODbL) 1.0. `server/countries.json` is a database derived from it and stays under ODbL.
- Borders: Natural Earth, public domain. Street map: © OpenStreetMap contributors, ODbL.
- Satellite pictures: NASA EOSDIS GIBS.
- Bundled libraries are listed in `public/vendor/README.md`.
