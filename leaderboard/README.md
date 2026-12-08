# Precision Ascent leaderboard

Score server for the Play game on precisiondesign.club: a Cloudflare Worker (`worker.js`) with a D1 database (`schema.sql`).

- Deploy: GitHub Actions, "Deploy Ascent leaderboard" (needs repo secrets `CLOUDFLARE_API_TOKEN` and `ASCENT_ADMIN_KEY`). The address it deployed to is written to `deployed.json`.
- The game reads the address from `API` in `v2/src/game.js` (leaderboard section).
- Admin page: `<worker url>/admin?key=<ASCENT_ADMIN_KEY>` lists scores with Hide/Show links.
- Prize claims: the claim email includes a `/verify` link that says VALID only for the real weekly #1.
- Rules: highest floor, then fewer falls, then faster. One row per initials. Weeks reset Monday 12:00 AM US Eastern.
