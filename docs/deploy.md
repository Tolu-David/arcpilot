# Deploying ArcPilot (Vercel + Render)

The frontend runs on Vercel. The API server runs on Render, because it keeps state in memory and must be a long-lived process. Vercel forwards `/api/*` to Render, so the browser sees one origin.

Target: Arc Mainnet (chain 5042). Mainnet moves real USDC. Review the contract and every address before you start.

## 1. Render (API)

1. Push this repo to GitHub.
2. In Render: **New + > Blueprint**, pick the repo. It reads `render.yaml`.
3. When asked, enter `SELLER_ADDRESS` (your recipient wallet) and `AI_STUDIO_API_KEY`. `ARCPILOT_WRITE_TOKEN` is generated for you.
4. Deploy. Note the service URL, for example `https://arcpilot-api.onrender.com`.
5. Check `https://<your-service>.onrender.com/api/agent/treasury-status`. It must show `"chain":"Arc Mainnet","chainId":5042` and the contract `0xCa28CeDf2DF218Da3929e74355A081669751d91C`.

If the first start fails, read the logs. On mainnet the server stops unless the contract address, `SELLER_ADDRESS` and `ARCPILOT_WRITE_TOKEN` are all set.

## 2. Vercel (frontend)

1. If the Render URL in step 1.4 is not `https://arcpilot-api.onrender.com`, edit the `destination` in `vercel.json` first, then commit and push.
2. In Vercel: **Add New > Project**, import the repo. Settings come from `vercel.json` (Vite, `npm install --legacy-peer-deps`, output `dist`).
3. Add these Environment Variables for Production before the first build. They are baked into the public bundle:

| Variable | Value |
|---|---|
| `VITE_ARC_NETWORK` | `mainnet` |
| `VITE_ARCPILOT_CONTRACT` | `0xCa28CeDf2DF218Da3929e74355A081669751d91C` |
| `VITE_WALLETCONNECT_PROJECT_ID` | your WalletConnect project ID |

4. Deploy. Add the Vercel domain to the allowed domains of your WalletConnect project.

Do not put `SELLER_ADDRESS`, `ARCPILOT_WRITE_TOKEN`, `AI_STUDIO_API_KEY` or any private key in Vercel.

## 3. Verify

- Open the Vercel URL, connect the owner wallet, switch to Arc Mainnet.
- Agent Services must list the catalogue. If it shows "Agent server offline", the Vercel rewrite is pointing at the wrong Render URL or Render is asleep.
- Free Render services sleep after about 15 minutes idle and take up to a minute to wake. Open the API URL once before a demo.
- In-memory payment history and duplicate-request records reset when Render restarts. The contract still rejects a reused request ID onchain.

## Known limits

See `docs/prd.md` section 13 (known issues), in particular KI-1 (daily-limit window after long idle periods) and the single-key owner, pauser and rescuer roles.
