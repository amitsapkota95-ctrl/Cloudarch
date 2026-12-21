# Azure Architecture Studio

A minimalist, daylight-first Azure architecture diagramming and live tenant-discovery web app deployed as a **single Cloudflare Worker** (Workers Static Assets + Hono API + Cloudflare D1).

## Stack
- **Single Cloudflare Worker** (`wrangler.jsonc`): Serves Vite React static assets from `/dist` and Hono API routes on `/api/*`.
- **Database:** Cloudflare D1 (`DB` binding) with normalized master `components` inventory separated from per-diagram `diagram_nodes` placements.
- **Canvas & Layout:** `@xyflow/react` (React Flow) + hierarchical `elkjs` auto-layout (respects pinned nodes; manually dragging any node automatically sets `is_pinned = 1`).
- **State & Undo/Redo:** `zustand` + `zundo`.
- **Exports:** Retina PNG, Transparent SVG (`html-to-image`), **9:16 Reel / Hyperframes Export Mode** (select 2–5 nodes for transparent top-of-head vertical overlays or Remotion/Hyperframes JSON).
- **Azure Discovery:** Pure Web `fetch()` for Entra ID OAuth2 (`client_credentials`) and dual-KQL Azure Resource Graph REST API — zero Node.js Azure SDKs.

## API Routes (Hono)
- `GET/POST/PUT/DELETE /api/components`
- `GET/POST/PUT/DELETE /api/diagrams`
- `GET/PUT /api/diagrams/:id/graph` (batch load/save nodes + edges)
- `POST /api/sync/azure` (live Entra ID + Resource Graph sync, plus `mock: true` and `dryRun: true` modes)
- `POST /api/diagrams/import` (Bearer `API_TOKEN`-protected endpoint for external AI agents pushing `{ title, nodes, edges }` directly into D1)

## Quick Start (Local Development)

```bash
# 1. Install dependencies
npm install

# 2. Download official Azure SVG icons & generate public/azure-icons/manifest.json
npm run fetch-icons

# 3. Apply Cloudflare D1 schema locally
npm run db:migrate:local

# 4. Build frontend static assets and run the single Worker locally
npm run preview
```

To test `POST /api/diagrams/import` locally, add `API_TOKEN=your-dev-token` to `.dev.vars` (ignored by git):

```bash
curl -X POST http://127.0.0.1:8787/api/diagrams/import \
  -H "Authorization: Bearer your-dev-token" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "AI Generated Spoke",
    "nodes": [
      { "id": "gw", "name": "appgw-prod", "service_type": "microsoft.network/applicationgateways", "sku": "WAF_v2", "region": "eastus2" },
      { "id": "aks", "name": "aks-prod", "service_type": "microsoft.containerservice/managedclusters", "sku": "Standard_D4s_v5", "region": "eastus2" }
    ],
    "edges": [
      { "from": "gw", "to": "aks", "label": "HTTPS Ingress", "animated": true }
    ]
  }'
```

## Deploying to Cloudflare

```bash
npx wrangler d1 create azure-architecture-studio-db
# Put returned database_id into wrangler.jsonc
npm run db:migrate:remote

# Worker secrets for live Azure sync & Agent Import API
npx wrangler secret put AZURE_TENANT_ID
npx wrangler secret put AZURE_CLIENT_ID
npx wrangler secret put AZURE_CLIENT_SECRET
npx wrangler secret put AZURE_SUBSCRIPTION_IDS
npx wrangler secret put API_TOKEN

npm run deploy
```
