// ahead.mjs — how many days ahead a day's puzzles can be read by anyone. Further off, they're sealed
// (cli.mjs seal, workers/sponsor-crm/src/sealed.js). The page's offline download takes the next 8 days
// (scripts/app/offline.js), so it can't be less than that.
export const READY = 8;
