# TibaFlow

**No clinic runs dry while the next one lets medicine expire.**

[Live demo](https://bytegigs-labs.github.io/TibaFlow/) · [Pitch deck](docs/deck/) · [Devpost copy](DEVPOST.md)

TibaFlow predicts medicine stockouts weeks ahead from plain SMS reports, and moves near-expiry surplus between nearby clinics before it is wasted. *Tiba* is Swahili for treatment.

Built for **Code for Change 2026**, targeting SDG 3.3 (end HIV, TB and malaria epidemics), SDG 3.8 (access to essential medicines) and SDG 12.5 (reduce waste).

![TibaFlow dashboard](docs/gallery/01-dashboard.png)

## The problem

Since the 2025 aid cuts, clinics across Kenya and the region ration ARVs and run out of TB and malaria drugs, while other shelves, sometimes 70 km away, hold the same medicine until it expires. Reporting is monthly and upward-only, so no one sees both shelves in time.

## What it does

| Step | What happens |
|---|---|
| **1. Report by SMS** | Pharmacists text `DSP 4821 TLD 3` from any feature phone. No app, no data bundle. |
| **2. Forecast** | Exponentially weighted demand per facility and product; first-expiry-first-out simulation of every lot. |
| **3. Rebalance** | Nearest donor within 150 km, soonest-expiring lots first, only what the recipient can use before expiry. |
| **4. Approve** | One click dispatches, exports a waybill and writes an append-only audit event. Out of range → escalated. |

### SMS commands

```
STK <PIN> <CODE> <QTY> <YYYY-MM>[; ...]   physical count of one lot
DSP <PIN> <CODE> <QTY>[; ...]             units dispensed today
BAL <PIN> <CODE>                          days of cover + incoming transfer
```

Demo senders and PINs are shown in the SMS panel (Mandera: `+254700000101`, PIN `4821`).

## Run it

Requires Node 20+.

```bash
npm install        # dev dependency: esbuild only
npm test           # 41 tests, node:test, no framework
npm start          # builds and serves http://localhost:5173
npm run build      # writes dist/index.html, a single self-contained file
```

`dist/index.html` has no external requests and opens straight from disk. A GitHub Actions workflow tests, builds and deploys it to GitHub Pages on every push to `main`.

## Architecture

```
src/
  core/            pure domain logic, runs in Node and the browser
    forecast.js    EWMA demand, cover classification, FEFO expiry simulation
    analyze.js     state → stock position per facility × product
    rebalance.js   expiry-aware nearest-donor transfer planner + escalations
    store.js       event-sourced store (STOCK_COUNT, DISPENSED, TRANSFER)
    sms.js         strict allow-list SMS grammar
    security.js    PBKDF2 PINs, constant-time compare, rate limit, lockout
    gateway.js     inbound SMS pipeline: replay → rate → sender → lockout → parse → PIN → apply
    engine.js      evaluate(state, today) → positions, plan, summary
  data/seed.js     deterministic synthetic network (12 real towns, synthetic stock)
  ui/              zero-dependency DOM views; no innerHTML
test/              engine, SMS, security and export tests
scripts/build.mjs  esbuild bundle → single HTML with hash-pinned CSP
```

The core is pure: the same state and date always produce the same plan, which makes every recommendation reproducible for auditors.

### Key formulas

Days of cover $= \text{on hand} / \hat d$, where demand $\hat d_t = \alpha x_t + (1-\alpha)\hat d_{t-1}$, $\alpha = 0.25$, seeded with the first week's mean.

Units of a lot at risk of expiry, processing lots by expiry date:
$\text{atRisk}_i = q_i - \min\big(q_i,\ \max(0,\ \lfloor \hat d \cdot \text{daysLeft}_i \rfloor - \textstyle\sum_{j<i} \text{used}_j)\big)$

Thresholds live in [`src/core/policy.js`](src/core/policy.js): 14-day lead time, 30-day minimum, 45-day target, 75-day surplus, 150 km reach.

## Security

| Threat | Control |
|---|---|
| PIN brute force | PBKDF2-SHA256, 120k rounds, per-enrolment salt; lockout after 5 failures |
| Timing attacks | Constant-time hash comparison |
| Flooding / replay | Per-sender sliding-window rate limit; message-ID de-duplication |
| Enrolment probing | Identical reply for every unknown number |
| Malformed or hostile SMS | Allow-list grammar, bounded length and quantities, never throws |
| XSS | DOM built with `textContent` only; hash-pinned CSP, `default-src 'none'` |
| CSV / formula injection | Waybill cells starting with `= + - @` are neutralised |
| Privacy | No patient data at all; audit log masks phone numbers |
| Tampering | Append-only, frozen event log |

Production deployment would add gateway signature verification on the SMS webhook, server-side storage, and role-based access for approvals.

## Data

Facility locations are real towns in Mandera, Wajir, Garissa, Isiolo and Marsabit counties. **All stock and consumption figures are synthetic** and generated from a fixed seed.

## Team

Built by [ByteGigs Labs](https://github.com/ByteGigs-Labs).

## License

MIT
