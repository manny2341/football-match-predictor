# 🚀 Prototype Deployment Guide

Send the app to real testers today. Three stacks, one API:

```
┌───────────────┐          ┌────────────────┐
│  Next.js web  │  fetch → │                │
│    Vercel     │          │                │
└───────────────┘          │   FastAPI      │
                            │   Railway      │
┌───────────────┐          │                │
│  Expo mobile  │  fetch → │  (Python +     │
│  Expo Go / EAS│          │   trained ML)  │
└───────────────┘          └────────────────┘
```

## Deploy in this order
1. **API on Railway** first (both frontends need its URL)
2. **Web on Vercel** (shareable URL your testers open in a browser)
3. **Mobile on Expo Go** (QR-code, scanned by testers who install Expo Go)

---

## 1️⃣ API — Railway ($0-5/mo)

**Why Railway, not Vercel?**
Our model needs `xgboost`, `lightgbm`, `scipy` — bundled they blow past
Vercel's 50 MB Python-serverless limit. Railway's Nixpacks builder has no
such limit and starts from ~$5/mo (free tier: 500h/month, enough for a
prototype).

```bash
# 1. Install CLI + sign up
brew install railway
railway login

# 2. From repo root
cd ~/football-match-predictor
railway init          # link a new project

# 3. Deploy
railway up            # builds + deploys using railway.json + Procfile

# 4. Grab the public URL Railway printed, e.g.
#    https://bankerai-api-production.up.railway.app
```

Set these environment variables in the Railway dashboard:
- `ALLOWED_ORIGINS` = `https://your-vercel-domain.vercel.app,https://bankerai.ng`

Health-check: open `https://your-api.up.railway.app/` — should return
`{"ok":true,"brand":"BankerAI","leagues":8}`.

### Alternatives that also work
- **Render** — similar to Railway, $7/mo starter tier
- **Fly.io** — free 3 shared-CPU VMs; a bit more setup
- **Google Cloud Run** — cheapest at scale, longer setup

---

## 2️⃣ Web — Vercel (free)

```bash
# 1. Install CLI + sign up
npm i -g vercel
vercel login

# 2. From the web/ folder
cd web
npm install           # first time only
npm run dev           # smoke test locally: http://localhost:3000

# 3. Deploy
vercel                # follow prompts — pick "New project"
```

In the Vercel dashboard:
- **Environment variables** → add `NEXT_PUBLIC_API_URL` = your Railway URL
- Redeploy from the dashboard so the env var picks up

### Custom domain
Vercel dashboard → Project → Settings → Domains → add `bankerai.ng`.
Cloudflare DNS: `CNAME bankerai.ng → cname.vercel-dns.com`.

### Cloudflare geo-restriction (Africa-only)
Cloudflare dashboard → Security → WAF → Firewall Rules:

```
Field: Country
Operator: is not in
Value: NG, GH, KE, ZA, EG, TZ, UG, CM, SN, CI, MA
Action: Block  (or Managed Challenge)
```

---

## 3️⃣ Mobile — Expo Go (free during prototype)

Testers install **Expo Go** (App Store / Play Store), scan your QR code,
and your app runs — no App Store review needed.

```bash
cd mobile
npm install
```

Point the app at your live API in `app.json` (already set to localhost by
default):

```json
"extra": { "apiUrl": "https://your-api.up.railway.app" }
```

### Local dev — share on WiFi
```bash
npx expo start
# scan the QR code with Expo Go — works over local WiFi
```

### Publish for remote testers (recommended)
```bash
npm install -g eas-cli
eas login
eas update:configure   # creates EAS project
eas update --branch preview
```

You'll get a URL like `https://u.expo.dev/update/<id>`. Share that with
testers — they open it inside Expo Go and it fetches your latest build.

### When you want app-store apps
```bash
eas build --profile preview --platform android  # → APK for direct sideload
eas build --profile preview --platform ios      # → TestFlight
```

---

## 4️⃣ Testing checklist before sharing with users

- [ ] Open Railway API URL — health check returns `ok:true`
- [ ] Open Vercel URL — landing page renders, backtest section loads real picks
- [ ] Fill signup form on web — check Railway logs for the `/signup` POST
- [ ] Open Expo Go link on your phone — all 5 screens navigate
- [ ] Test signup from Expo Go — same DB row appears
- [ ] Verify geo-block by using a VPN to Europe — block page appears

---

## 5️⃣ Share with testers

**Email / WhatsApp template:**

> Hey [Name] 👋
>
> I'm testing BankerAI, an AI football-tips app I've been building for the Nigerian market.
>
> **Web** (any device): https://your-project.vercel.app
> **Mobile** (install Expo Go first): [share EAS update URL]
> **Your Gold-tier code:** TEST-XXXXXX (unlocks premium features for you to try)
>
> Would love a 👍 or 👎 with one sentence when you get a chance — no pressure to write more.
>
> Thanks!

Generate 10 more Gold codes any time:
```bash
python3 -m nigeria.seed_invites --n 10 --label "Twitter round 2"
```

---

## 6️⃣ See what testers did

- `python3 -m streamlit run nigeria/prototype.py -- --server.port 8888`, then
  open http://localhost:8888/?admin=1
- Or query the SQLite DB directly:
  ```bash
  sqlite3 nigeria/bankerai.db "SELECT event_type, COUNT(*) FROM analytics_events GROUP BY event_type"
  ```

---

## Cost summary

| Service | Free tier | Paid start |
|---|---|---|
| Railway (API) | 500 hr/mo | $5/mo |
| Vercel (web)  | 100 GB bw/mo | $20/mo |
| Cloudflare (geo/DNS) | forever | – |
| Expo Go / EAS | 30 updates/mo | $19/mo |
| Domain | – | ~$8/yr |

**Prototype phase (first ~200 testers): $0 — everything fits inside free tiers.**
