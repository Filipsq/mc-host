# Going live on one server

Everything runs on one machine: the website, the database, and the agent that starts each
Minecraft server in Docker. See the "Hosting setup" section of the plan for why.

## 1. Buy the domain and the server

1. **Domain:** buy `mchosting.pl` from any registrar (OVH sells .pl domains too, so everything can sit
   in one account).
2. **Server:** start small with a **Hetzner CAX21** (4 Arm cores, 8 GB RAM, 80 GB disk, about
   €11 a month plus VAT, billed by the hour, cancel any time). OVH's VPS-2 would also do, but it was
   sold out everywhere in October 2026.
   1. Sign up at <https://console.hetzner.com> (Hetzner may ask for ID or a card check first).
   2. Make a project, then **Add server** with: location **Nuremberg** or **Falkenstein**, image
      **Ubuntu 24.04**, type **Shared vCPU → Arm64 (Ampere) → CAX21**, networking **Public IPv4**
      and **IPv6** both on. Skip the SSH key, volumes, firewalls and backups.
   3. When it's ready, Hetzner emails you its **IP address** and a **root password**.

   Any other machine with Ubuntu 24.04 and at least 8 GB works the same way. Once players fill it,
   move to a bigger one, taking worlds, accounts and addresses along. Until then the site never
   sells more than the server can hold (see "Server memory" below).
3. **DNS:** in the registrar's DNS settings for the domain (OVH: Web Cloud → Domain names →
   mchosting.pl → DNS zone), add two records pointing at the server's IP:

   | Type | Name | Value |
   | --- | --- | --- |
   | A | `@` (the domain itself) | server IP |
   | A | `*` (wildcard, for `ekipa.mchosting.pl` addresses) | server IP |

   Remove any other A records for `@` or `www` that the registrar added by default. DNS changes can
   take from a few minutes to a few hours to work everywhere.

## 2. Install

1. **Make a GitHub token** (the repository is private, so the server needs one to download it):
   GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens →
   Generate new token. Under "Repository access" pick only `Filipsq/mc-host`, and under
   "Permissions" set **Contents** to **Read-only**. Copy the token.
2. **Log in to the server:** on Windows open PowerShell, on a Mac open Terminal, and type
   `ssh root@SERVER_IP` with the password from Hetzner's email (it asks you to choose a new one
   the first time). On a server that gives you a user like `ubuntu` instead, log in as that user
   and type `sudo -i` to become root.
3. **Run:**

   ```bash
   git clone https://github.com/Filipsq/mc-host
   cd mc-host/deploy
   ./setup.sh
   ```

   `git clone` asks for a username (`Filipsq`) and a password: paste the token from step 1.
   `setup.sh` asks for the domain: type `mchosting.pl`.

It installs Docker, opens only the needed ports (SSH, 80, 443, 25565, 30000–30999/UDP for
Bedrock and crossplay, and 30000–30999/TCP for Terraria, 31000–31999/UDP for Simple Voice Chat, 32000–32999/TCP for BlueMap web maps, 40000–59999/UDP for Bedrock servers over NetherNet), generates passwords into `deploy/.env`, and starts everything. The first build takes a
few minutes. The site is then live at `https://mchosting.pl`; HTTPS is set up automatically as soon
as the DNS records from step 1 work.

Free servers work straight away. Paid plans show "payments unavailable" until the Stripe keys are
added below.

## 3. Payments

1. In the Stripe Dashboard, turn on **Card, BLIK and Przelewy24** under Settings → Payment methods.
2. Under Developers → Webhooks, add the endpoint `https://mchosting.pl/api/stripe/webhook` with the
   events `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
   `checkout.session.async_payment_failed` and `checkout.session.expired`.
3. Put the secret key and the webhook signing secret into `deploy/.env`, then run
   `docker compose up -d` in `deploy/` again.

Use test keys (`sk_test_…`) first and pay with Stripe's test cards and test BLIK codes. Test keys
take no money, so while they're in, only admins can check out; customers see "payments unavailable"
and the admin panel says Stripe is on a test key. For real payments, switch the Dashboard to live
mode, do steps 1 and 2 there again (live mode has its own payment methods and webhooks, and Managed
Payments must be off there too) and put the live secret key (`sk_live_…` or a restricted `rk_live_…`
with Checkout Sessions write access) and the live webhook's signing secret into `deploy/.env`. The
publishable key (`pk_live_…`) isn't used: checkout happens on Stripe's own page.

Also turn on **Successful payments** under Settings → Customer emails, so every buyer gets a receipt by
email. Polish consumer law expects a confirmation of the purchase on a "durable medium", and the receipt
covers that until the site sends its own emails.

### Discord bot

Players can see and start a server from Discord. Make an application on discord.com/developers/applications
and put its Application ID, Public Key and bot token (Bot > Reset Token) into `deploy/.env` as `DISCORD_APP_ID`,
`DISCORD_PUBLIC_KEY` and `DISCORD_BOT_TOKEN`. Run `docker compose up -d --force-recreate web` in `deploy/`, and only
then set the application's Interactions Endpoint URL to `https://mchosting.pl/api/discord`: Discord checks it on
saving. Within five minutes the site tells Discord the commands (`/serwer`, `/polacz`, `/odlacz`), and the panel's
"Dostęp znajomych" page shows how to add the bot, under the start link.

### BLIK, transfers and paysafecard (CashBill)

Stripe doesn't take paysafecard, and CashBill charges far less for BLIK and bank transfers on small
amounts, so those go through CashBill (cashbill.pl) and cards stay with Stripe. In the CashBill panel,
make a payment point for `mchosting.pl` with the "Web Service" interface and the server confirmation
address `https://mchosting.pl/api/cashbill/notify`, and ask CashBill to turn on the paysafecard channel.
Put the point's id and key into `deploy/.env` as `CASHBILL_SHOP_ID='…'` and `CASHBILL_SECRET='…'`, then
run `docker compose up -d --force-recreate web` in `deploy/`. When paying in złoty a second button,
"BLIK, przelew, paysafecard", then shows next to the card one (new servers, the Plan page and console
joining), and Stripe Checkout offers cards only there. Upgrades and add-ons stay on Stripe with all its
methods. `CASHBILL_TEST=1` uses CashBill's test environment; `CASHBILL_CHANNEL` sends every buyer to one
CashBill channel.

### Mcoins for the own network (/mcoiny)

Players buy mcoins for the own mchosting.pl network (Filipsq/mc-server) on `/mcoiny`, paid like a plan
(cards through Stripe, BLIK and transfers through CashBill). `setup.sh` makes `MCOIN_SERVER_KEY` in
`deploy/.env` once; without it the shop is off. Copy the key into the network's
`plugins/MchostingCore/config.yml` (`mcoins.key`). The core plugin then asks
`POST /api/mcoins/claim` for paid mcoins of players who join (and of players online, every minute), and
each order is given out once.

## Emails

The site sends password reset links by email through [Brevo](https://www.brevo.com) (free for up to
300 emails a day, data kept in the EU). Until it's set up, no emails go out and reset links only
appear in `docker compose logs web`.

1. Create a Brevo account and wait for it to be approved for sending.
2. Under Senders, Domains & Dedicated IPs → Domains, add `mchosting.pl`. Brevo shows a few DNS records
   (a `brevo-code` TXT, DKIM and DMARC). Add them in the domain's DNS zone at OVH, then click
   Authenticate in Brevo. Without this, emails land in spam or bounce.
3. Under SMTP & API → API keys, generate a key and put it in `deploy/.env` as `BREVO_API_KEY=…`.
4. Run `./setup.sh` again.

Emails come from `no-reply@mchosting.pl`; set `MAIL_FROM` in `deploy/.env` to use another address on
the same domain. The API goes over HTTPS, so Hetzner's block on outgoing mail ports doesn't matter.

Above 300 emails a day Brevo still accepts them but delivers them late or never. The admin overview
("Maile dziś") shows how many went out and how many are left. When few are left, the site holds back
reminders and discounts first (`src/lib/mailBudget.ts`). A bigger Brevo plan is noticed by itself.

## Phone app and notifications

The site installs as an app: on Android, Chrome offers "Install app" (or the button on the panel's
"MCHosting app for your phone" card); on an iPhone, Safari → Share → Add to Home Screen. It opens the
server list full screen, without the browser bar.

Users who turn on notifications on that card get them on the device when a plan is paid, ends in 3
days, is suspended or is about to be deleted, when the help chat gets a reply and when a referral
pays out. Admins get one when a user writes in the help chat. An iPhone only gets them in the app
added to the home screen (iOS 16.4 or newer). `setup.sh` makes the key pair the notifications are
signed with (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` in `deploy/.env`); keep them unchanged, since new
keys cut off every phone that turned notifications on.

## AI server creator

On the home page and the new server page, players can describe the server they want and Claude (by
Anthropic) picks the game, mod pack, plan, plugins and game settings; they check the filled-in form and
create it as usual. Until it's set up, the AI boxes are hidden.

1. Create an account at [console.anthropic.com](https://console.anthropic.com), add credit under
   Billing (prepaid; $10 goes a long way) and, if you like, a monthly spend limit there too.
2. Under API keys, create a key and put it in `deploy/.env` as `ANTHROPIC_API_KEY=…`.
3. Run `./setup.sh` again.

`AI_MODEL` picks the model of the free preview in "Utwórz z AI": `claude-haiku-5-5` (the default,
well under a grosz a use) or `claude-opus-5-5` (better picks, roughly $0.02 a use). The paid AI
assistant has its own `AI_ASSISTANT_*` settings (see `.env.example`); its levels, prices, budgets and
top-ups are in `src/lib/assistant.ts`. Each player may use it `AI_DAILY_LIMIT` times a day and
the whole site `AI_MONTHLY_LIMIT` times a month; the admin overview shows this month's use and an
estimated cost.

## Help chat bot (OpenBot)

An [OpenBot](https://openbot.site) routine can answer simple questions in the help chat. Each
customer message goes to the routine's webhook with the customer's servers and the chat
(`src/lib/supportBot.ts`); the routine answers by POSTing `{ "token", "text", "escalate", "screenshot"?, "image"? }` (screenshot: a key of a ready panel screenshot, image: base64) to
`/api/support/bot`. A hand-over (`"escalate": true`), a failed webhook, or no answer within 2 minutes
sends the question to the admins as before, and the bot then stays quiet in that chat for 24 hours,
as it does after an admin answers. Customers can also press "Chcę rozmawiać z człowiekiem".

1. In OpenBot, make a routine with a webhook trigger and copy its address and signing secret.
2. Put them in `deploy/.env` as `OPENBOT_WEBHOOK_URL=…` and `OPENBOT_WEBHOOK_SECRET=…`, then run
   `./setup.sh` again.
3. Admin > Czat has two switches: while an admin is on the site (off at first) and while none is
   (on at first). Hand-overs send admins a phone notification saying why.

OpenBot runs on the admin's computer, so while it's off every question waits the 2 minutes and goes
to the admins.

### The bot built into the site

OpenBot runs on the admin's computer and its relay can fail (503), so the site has its own bot
too (`src/lib/supportBotBuiltin.ts`): it asks Google Gemini or Claude directly, with the same
knowledge, screenshots and hand-over rules. Set `SUPPORT_BOT=gemini` and `GEMINI_API_KEY`
(a free key from aistudio.google.com; on the free tier Google may use the chats to improve its
models) or `SUPPORT_BOT=claude` (uses `ANTHROPIC_API_KEY`, `SUPPORT_BOT_MODEL` defaults to Haiku)
in `deploy/.env`, then run `./setup.sh`. With OpenBot set up too, OpenBot answers first and the
built-in bot steps in when OpenBot can't take the question or hasn't answered within a minute.
Without OpenBot the built-in bot answers every question at once.

### Screenshots the bot sends

When a customer asks where something is, the bot can send a ready screenshot of the panel with the
spot outlined. They live in `public/pomoc/<key>.png`; `src/lib/supportScreens.json` lists them with
the page, what to outline and when each fits (the bot gets that list with every question). After a
panel change, retake them with a **test account** that has one made-up server (never a customer's or
an admin's account), on a computer with Playwright (`npm i -g playwright && npx playwright install chromium`):

```
SHOTS_URL=https://mchosting.pl SHOTS_EMAIL=<test account> SHOTS_PASSWORD=<its password> NODE_PATH=$(npm root -g) node scripts/support-screenshots.mjs
```

Keep the password in your shell or `deploy/.env`, never in the repo. Look the pictures over, then
commit them; the site serves them after the next update.

## CurseForge mod packs

With a CurseForge API key the home page shows CurseForge's 10 most popular mod packs that run on our
plans, and players can start a server from one in a click or paste a CurseForge link under "Inna
paczka". The server's image downloads and installs the pack on its first start. Packs with a mod
whose author forbids downloads outside CurseForge can't be installed that way, so they aren't
offered. Until a key is set, all of this is hidden.

1. Apply for a key at [console.curseforge.com](https://console.curseforge.com). Say what it's for:
   listing popular packs on the site and installing them on customers' servers. The list is kept
   only in memory and refreshed every hour.
2. Put it in `deploy/.env` in single quotes, because CurseForge keys contain `$`:
   `CF_API_KEY='$2a$10$…'`.
3. Run `./setup.sh` again.

## When a plan runs out

Paid plans don't renew by themselves. Three days before the end, the owner gets a reminder by email.
When the period ends, the server is stopped and suspended (its memory is free for others) and the
owner is told. The world is kept for 21 days; three days before it goes the owner gets one last
email, and then the billing job deletes the server with its world and backups. Its payments stay in
the admin panel. A server isn't deleted for 7 days after anyone ordered something for it, even if the
order wasn't paid in time (a transfer before a long weekend arrives days later), and paying (or
adding free days in the admin panel) before then brings it back as it was.

Free servers nobody uses for 30 days are deleted too, at the end of the day named in the email sent
3 days before. Playing, a start (also one that failed) and anything the owner or a friend does in the
panel count as using it; so does a player turned away because the machine was full. Orders keep a free
server as above, and so do the days left of the AI assistant, console joining or an own domain. If a
machine can't tell whether anyone was there, its servers wait. The rule is in `src/lib/idle.ts`
(`npm test` checks it).

## Terms and privacy

The terms (`/regulamin`), privacy policy (`/polityka-prywatnosci`) and contact page (`/kontakt`) show
highlighted blanks until the owner's details are filled in `src/lib/company.ts`: name or company,
address, NIP (if any), contact email and the date the terms take effect. Have them checked by a lawyer
before taking real payments.

## Server memory

`setup.sh` works out how much memory the Minecraft servers may share and writes it to `deploy/.env`
as `MEMORY_LIMIT_MB` (on an 8 GB server that's about 5 GB). It also writes `MEMORY_OVERBOOK=2`:
paid plans are sold up to 2 times that memory (about 10 GB on an 8 GB server), as most hosts do.
That works because a stopped server uses no memory, and a running Java server starts small and only
grows as far as its players need, up to its plan. Once it's all sold, the site shows paid plans as
sold out.

On an 8 GB server that means, for example, three Starters or one Standard and one Starter. A single
server can't get more than the machine really has, so Pro (10 GB) shows as sold out until you move
to a bigger machine.

Free servers only use memory while someone plays. One starts only when the running servers' plans
still fit in the overbooked limit and the machine really has its memory free with 1 GB to spare;
otherwise it waits ("all free slots are taken, try again in a few minutes") until another falls
asleep. Paid servers always start.

Every machine keeps about 8% of its memory free. When less is left, the agent puts free servers to
sleep (world saved, a join wakes them), the emptiest first; with none left and under 4%, it restarts
a paid Java server that nobody is on, so Java gives back what it grew into. If the machine runs out
anyway, the kernel kills free servers first, then small plans, and the biggest last
(`docker compose logs agent | grep "memory guard"` shows what it did).

The bet is that not every server uses all of its memory at the same moment. If they ever do,
servers are stopped in the order above. The admin panel shows the machine's real
RAM use; when it stays high, lower `MEMORY_OVERBOOK` or move to a bigger machine. `MEMORY_OVERBOOK=1`
turns overbooking off: paid servers then keep their memory even when switched off, so their owners
can always start them.

To change either, edit `deploy/.env` and run `docker compose up -d` in `deploy/`. Servers made
before an update pick up the smaller starting memory the next time their settings are saved.

## A second machine

When the main machine is full and a bigger one isn't available, add another game machine at any
provider (Hetzner, OVH, ...). It only runs the agent and Minecraft servers; the website, database and
Java router stay on the main one, which reaches it through an encrypted WireGuard tunnel.

1. Buy a VPS with Ubuntu 24.04 and note its IP, user (`root` at Hetzner, `ubuntu` at OVH) and password.
2. On the main machine: `cd ~/mc-host && git pull && cd deploy && ./add-node.sh n2 root@<its IP>`
   It asks for the new machine's password, sets everything up there and adds it to the site.
3. In your DNS, add an A record `n2` pointing at the new machine's IP. `add-node.sh` and
   `update-nodes.sh` say `WRONG DNS` when a machine's record leads elsewhere: Bedrock, voice chat and
   web maps on that machine don't work until it's right (after a mistake is fixed, rebuild its Bedrock
   and crossplay servers in Admin > Przegląd > Narzędzia).

New servers go to the machine with the most room. Java players still type `name.mchosting.pl`: the
main machine's router passes them on through the tunnel, so a server on the second machine sees
every player with the main machine's IP. Bedrock, Terraria and crossplay servers there join at
`n2.mchosting.pl:port`. To update all the extra machines at once after updating the site, run
`./update-nodes.sh` on the main machine: it builds the agent once and updates every machine in
`NODES` at the same time (one that still asks for a password is done after the others). Running
`./add-node.sh` for one machine again also still works.

Terraria with mods (tModLoader) runs only on x86 machines (amd64): its image and Steam parts don't
exist for Arm. `setup.sh` and `add-node.sh` note each machine's processor (`GAME_ARCH` in `.env`,
`arch` in `NODES`), and new tModLoader servers go only to an x86 machine; with none, the site says
the plan is sold out.

## Backups

Paid servers are backed up once a day (Starter keeps the last one, Standard 7, Pro 14), and owners
can download, restore or make one in their server's panel. The backups sit in the `mchost-backups`
Docker volume on the same disk, so they cover griefing and mistakes, not losing the machine itself.
For that, turn on Hetzner's own backups for the server (Backups tab in the Hetzner console, 20% of
the server's price).

`du -sh /var/lib/docker/volumes/mchost-backups` shows how much space they take.

## Files and plugins

Owners can browse, upload (up to 1 GB a file), edit, unzip and delete their server's files in the
panel. The agent reaches them in `/var/lib/docker/volumes`, which `docker-compose.yml` mounts into
it. Uploads stop when less than 4 GB of disk would be left (`MIN_FREE_DISK_MB`).

Each plan also has its own disk space (Free 2 GB, Starter 10 GB, Standard 20 GB, Pro 40 GB, set in
`src/lib/plans.ts`; backups don't count). Uploads that would go over it are refused. The agent
measures every server every 10 minutes, and a server whose world grows more than 10% past its limit
is stopped until its owner deletes files or moves to a bigger plan. The admin panel shows each
server's disk use and lists the ones over their limit. `df -h /` shows the machine's disk as a whole.

Plugins are picked from Modrinth in the panel and downloaded by the server itself when it starts.

## Films for TikTok and YouTube

Metricool publishes a film only from a public link, so our own films are put on the site for a short
while: `PUT /api/filmy?publish=<date and time>` with `Authorization: Bearer <PROMO_FILES_KEY>` and an
mp4, png or jpg as the body answers with a link under `/filmy/`. Each file is deleted a day after its
publication date. At most 400 MB a file and 3 GB together, and never when less than 5 GB of disk would
be left. `setup.sh` makes the key; `grep PROMO_FILES_KEY .env` shows it.

## Admin panel

Sign up on the site with your own email, then make that account an admin:

```bash
cd ~/mc-host/deploy && ./admin.sh you@example.com
```

An **Admin panel** button then appears under My servers (or go to `/admin`). It shows the machine's
memory, disk and CPU load, every server, user and payment, and what needs attention (crashed servers,
plans ending soon, suspended servers). From a server's admin page you can open its normal panel
(console, files, settings, as if you were the owner), add free days to a paid plan, make
`mchosting.pl` itself the address of a Java server (one at a time; it needs no DNS change, since the
domain already points at the router), or delete it.
`./admin.sh --remove you@example.com` takes admin away again. Nobody can become an admin from the
site itself.

## Claude's diagnostics access

`/admin/claude` makes a key with which a Claude cloud session reads the state of the machines and
servers (`GET /api/diag`, `src/lib/diag.ts`): load, memory, Docker, kernel kills, logs, consoles,
where a server's files are. It only reads, answers without IPs, passwords and keys, and every call
is listed on that page. Save the key as a network secret for `www.mchosting.pl` in the Claude
environment (one secret works per host, and `mchosting.pl` has the films' one). The agent needs the
machine's processes (`pid: host`) and `/dev/kmsg` for it; both are in the compose files.

## Updating

```bash
cd mc-host && git pull && cd deploy && ./setup.sh
```

## Useful commands (run in `deploy/`)

| | |
| --- | --- |
| `docker compose logs -f web` | Website logs |
| `docker compose logs -f agent` | Agent and router logs (who joined, which servers slept or woke) |
| `docker compose ps` | What's running |
| `./admin.sh you@example.com` | Make an account an admin (see Admin panel) |
| `docker ps --filter label=mchost.server` | The Minecraft server containers |
| `docker stats --no-stream` | How much memory each container uses right now |
