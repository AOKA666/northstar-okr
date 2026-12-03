# Northstar OKR

Personal OKR dashboard with Cloudflare Workers and Durable Objects. Login uses a signed, secure 30-day cookie. Wallpaper access uses a separate read-only token.

## Deploy

Install Node.js, then run `npm install`, `npx wrangler login`, `npx wrangler deploy`. Configure `ADMIN_PASSWORD` and `WALL_TOKEN` with `npx wrangler secret put ADMIN_PASSWORD` and `npx wrangler secret put WALL_TOKEN`. Use strong distinct secrets. Never commit them or personal backups. Visit `/okr` to sign in. Existing deployments retain their Durable Object data when redeployed with the same worker name and binding.

Wallpaper URL: `/wallpaper?token=YOUR_WALL_TOKEN`. Keep the URL private. Initial state import requires an authenticated same-origin JSON POST to `/api/import` and an empty store. The original two-level task splitting change is not included.
