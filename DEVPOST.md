# Devpost submission: copy-paste fields

## Project name
TibaFlow

## Elevator pitch
Clinics run out of HIV, TB and malaria drugs while nearby shelves let the same medicine expire. TibaFlow forecasts stockouts from plain SMS and routes the surplus to where it's needed.

## About the project

## Inspiration

In 2025 the funding behind much of East Africa's HIV, TB and malaria supply chain was cut almost overnight. Kenya had relied on US funding for nearly 70% of its HIV programming and about 30% of ARV procurement. Through 2025 and 2026 the reports kept coming: hospitals rationing ARVs, children's TB prevention running out at about one in seven facilities, and STI treatment stockouts lasting up to 218 days in surveyed counties.

The detail that stopped us was the paradox inside those reports. At one point Kenya's MEDS warehouse held about $34 million of HIV medicine it could not distribute, and WHO projected that 90 million tablets for neglected tropical diseases in Africa would expire by May 2026. The medicine often exists. It is on the wrong shelf, and nobody sees both shelves in time.

Monthly, upward-only reporting can't fix that. A pharmacist in Mandera with a feature phone needs to know *today* that Rhamu, 71 km away, holds TLD that will expire in seven weeks.

## What it does

TibaFlow is an early-warning and redistribution engine for a county's network of clinics.

1. **Report by SMS.** Pharmacists text `DSP 4821 TLD 3` (dispensed) or `STK 4821 TLD 40 2027-03` (lot count) from any phone. No app, no data bundle. `BAL 4821 TLD` replies with days of cover and any transfer on its way.
2. **Forecast.** For every facility and product it estimates daily demand and simulates each lot first-expiry-first-out, so it knows both *when a clinic runs out* and *how many units will expire on a shelf*.
3. **Rebalance.** It proposes transfers from the nearest facility with surplus or expiring stock, within 150 km, sending the soonest-expiring lots first, and only as many units as the recipient can use before they expire.
4. **Approve.** A county pharmacist approves each move in one click, exports a waybill, and every action lands in an append-only audit trail. Needs no neighbour can cover are escalated for an emergency order, with the nearest out-of-range surplus named.

In the demo network of 12 facilities across north-eastern Kenya, TibaFlow prevents **3 of 3** imminent stockouts, redirects **100% (KES 79,620)** of medicine that would otherwise expire, and correctly escalates a TB shortage whose nearest surplus is 176 km away.

## How we built it

The core is pure JavaScript with zero runtime dependencies, so the same code runs in Node and in the browser and every recommendation is reproducible.

- **Demand:** exponentially weighted moving average, seeded with the first week's mean so one noisy day can't dominate:
  $$\hat d_t = \alpha x_t + (1-\alpha)\hat d_{t-1}, \quad \alpha = 0.25, \qquad \text{cover} = \frac{\text{on hand}}{\hat d}$$
- **Expiry risk:** lots sorted by expiry; lot $i$ can only absorb demand not already consumed by earlier lots:
  $$\text{atRisk}_i = q_i - \min\Big(q_i,\ \max\big(0,\ \lfloor \hat d \cdot \text{daysLeft}_i \rfloor - \textstyle\sum_{j<i}\text{used}_j\big)\Big)$$
- **Rebalancing:** a greedy planner serves recipients most-urgent first and pulls from donors by great-circle distance. Donors give surplus above their own 45-day target or units that would expire anyway, never more.
- **State:** an event-sourced store (`STOCK_COUNT`, `DISPENSED`, `TRANSFER`). The log is the audit trail.
- **SMS gateway:** replay check → per-sender rate limit → registered sender → lockout → strict parser → PBKDF2 PIN check → apply.
- **UI:** hand-written DOM views (no `innerHTML`), SVG network map, bundled by esbuild into one self-contained HTML file with a hash-pinned Content-Security-Policy.
- **Quality:** 41 tests with Node's built-in `node:test`; GitHub Actions tests, builds and deploys to GitHub Pages.

## Challenges we ran into

- **Not moving medicine that will expire in transit or on arrival.** The first planner happily shipped 40-day-old stock to a clinic that would take 90 days to use it. We made the planner cap every lot at what the recipient can dispense before that lot's expiry date.
- **Not robbing Peter to pay Paul.** Donors may only give what sits above their own target cover or would expire regardless, so a transfer can never create a new stockout.
- **Security on a channel with no passwords.** SMS has no TLS and no sessions. We bound each phone to one facility, hashed PINs with PBKDF2, added lockout, rate limiting and replay protection, and made unknown numbers indistinguishable from each other so the service can't be used to probe who is enrolled.
- **Honest data.** Real facility stock data isn't public. We used real town locations with a deterministic synthetic generator and label it as synthetic everywhere.

## Accomplishments that we're proud of

- A working end-to-end loop: an SMS changes the forecast, the plan and the map within the same second.
- Every reachable stockout in the demo prevented and every expiring unit put to use, with the unreachable case escalated rather than hidden.
- Security controls that are actually tested, not just listed.
- Zero runtime dependencies and zero patient data.

## What we learned

- In supply crises the bottleneck is often visibility, not volume.
- Designing for a feature phone forces clarity: every reply has to fit in 160 characters and still tell a pharmacist what to do.
- Pure, deterministic core logic makes a health tool auditable: anyone can rerun a recommendation and get the same answer.

## What's next for TibaFlow

- A 90-day pilot with one county: a live SMS shortcode and 30 enrolled facilities.
- Sync with KHIS / DHIS2 so no one reports twice; USSD menus for guided reporting.
- Route batching so one vehicle serves several transfers.
- Business model: free for clinics; counties pay $15 per facility per month, about the cost of five packs of TLD, so rescuing five packs a month from expiry covers it. NGOs, distributors and pharmacy chains pay $25 per facility per month for multi-network views and API access.

## Built with
javascript, node.js, esbuild, html5, css3, svg, web-crypto-api, pbkdf2, sms, event-sourcing, node-test, github-actions, github-pages, playwright

## "Try it out" links
- Source code: https://github.com/ByteGigs-Labs/TibaFlow
- Live demo: https://bytegigs-labs.github.io/TibaFlow/

## Image gallery (upload in this order, all 3:2)
1. docs/deck/slide-01.png … slide-10.png (pitch deck)
2. docs/gallery/01-dashboard.png
3. docs/gallery/02-hiv-view.png
4. docs/gallery/03-sms-and-positions.png
5. docs/gallery/04-after-approval.png

## Sources
- The Standard (Kenya): US funding share of HIV programming and ARV procurement; MEDS undistributed stock; paediatric TB preventive therapy stockouts.
- Health Policy Watch / SHARP Project: STI medicine stockouts of up to 218 days.
- WHO figures via Thomson Reuters Foundation (TimesLive, Aug 2025): expiring NTD medicines in Africa.
- Afrobarometer / AllAfrica: Malawi TB-drug stockout warnings. TimesLive (Nov 2026): South Africa medicine shortages.
