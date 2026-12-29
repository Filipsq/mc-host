#!/usr/bin/env bash
# One-time setup (and later updates) on a fresh Ubuntu 24.04 server, as root:
#   git clone https://github.com/Filipsq/mc-host && cd mc-host/deploy && ./setup.sh
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v docker >/dev/null; then
  echo "Installing Docker..."
  curl -fsSL https://get.docker.com | sh
fi

# Docker itself weighs as much as one server when the processor is busy, so on a
# full machine it took 19 s to answer (n4, 2026-12-28). Give it ten times that.
# Takes effect at once, without restarting Docker or the servers.
systemctl set-property docker.service CPUWeight=1000 || true
systemctl set-property containerd.service CPUWeight=1000 || true

echo "Configuring the firewall..."
apt-get install -y -qq ufw >/dev/null
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null          # website (redirects to HTTPS)
ufw allow 443/tcp >/dev/null         # website
ufw allow 25565/tcp >/dev/null       # Java players, through the agent's router
ufw allow 30000:30999/udp >/dev/null # Bedrock players (and crossplay), one port per server
ufw allow 30000:30999/tcp >/dev/null # Terraria players, one port per server
ufw allow 31000:31999/udp >/dev/null # Simple Voice Chat, the server's port + 1000
ufw allow 32000:32999/tcp >/dev/null # BlueMap's web map, the server's port + 2000 (agent/webmap.go)
ufw allow 40000:59999/udp >/dev/null # Bedrock servers play over NetherNet, 20 ports each (agent/nethernet.go)
ufw --force enable >/dev/null
./game-firewall.sh install
./public-dns.sh

if [ ! -f .env ]; then
  # Ask until it looks like a domain: a stray Enter left over from pasting the
  # install commands would otherwise save it empty.
  DOMAIN=""
  until [[ "$DOMAIN" =~ ^[a-z0-9-]+(\.[a-z0-9-]+)+$ ]]; do
    read -rp "Domain for the site (e.g. mchosting.pl): " DOMAIN
    DOMAIN=$(echo "$DOMAIN" | tr -d '[:space:]' | tr '[:upper:]' '[:lower:]')
  done
  secret() { openssl rand -hex 32; }
  cat > .env <<ENV
DOMAIN=$DOMAIN
POSTGRES_PASSWORD=$(secret)
AUTH_SECRET=$(secret)
AGENT_TOKEN=$(secret)
CRON_SECRET=$(secret)
# From Stripe Dashboard → Developers. Leave empty until you're ready to take payments.
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
# "Zaloguj przez Google": the OAuth client from Google Cloud. Leave empty to hide the button.
AUTH_GOOGLE_ID=
AUTH_GOOGLE_SECRET=
PORT_RANGE_START=30000
PORT_RANGE_END=30999
ENV
  chmod 600 .env
  echo "Wrote deploy/.env with fresh secrets."
fi

if ! grep -qE '^DOMAIN=[a-z0-9]' .env; then
  echo "DOMAIN in deploy/.env is empty. Set it with:" >&2
  echo "  sed -i 's/^DOMAIN=.*/DOMAIN=mchosting.pl/' .env" >&2
  exit 1
fi

# How much plan memory all Minecraft servers together may use: the machine's
# RAM minus room for the system, website and database, less a margin for what
# Java needs on top of each plan. Change it in .env (e.g. after moving to a
# bigger machine) and run this script again.
if ! grep -q '^MEMORY_LIMIT_MB=' .env; then
  total_mb=$(awk '/^MemTotal/ {print int($2 / 1024)}' /proc/meminfo)
  echo "MEMORY_LIMIT_MB=$(( (total_mb - 1536) * 85 / 100 / 512 * 512 ))" >> .env
fi
# Paid plans are sold up to this many times that memory, since stopped servers
# use none and Java servers only what their players need (see README.md).
if ! grep -q '^MEMORY_OVERBOOK=' .env; then
  echo "MEMORY_OVERBOOK=2" >> .env
fi
# 1.5 was the default until 2026-10-15; it didn't leave room to earn on a plan.
sed -i 's/^MEMORY_OVERBOOK=1\.5$/MEMORY_OVERBOOK=2/' .env
echo "Minecraft servers may use up to $(grep '^MEMORY_LIMIT_MB=' .env | cut -d= -f2) MB of memory in total;"
echo "paid plans are sold up to $(grep '^MEMORY_OVERBOOK=' .env | cut -d= -f2) times that."

# What this machine's processor is (amd64 or arm64): tModLoader servers only
# run on amd64, so the site sends them to a machine that has one.
sed -i '/^GAME_ARCH=/d' .env
echo "GAME_ARCH=$(dpkg --print-architecture)" >> .env

# Emails (password reset links) go out through Brevo; see deploy/README.md.
if ! grep -q '^BREVO_API_KEY=' .env; then
  cat >> .env <<'ENV'
# From Brevo → SMTP & API → API keys. Without it no emails are sent and
# password reset links only show up in: docker compose logs web
BREVO_API_KEY=
# Sender address; empty means no-reply@ your domain.
MAIL_FROM=
ENV
fi
if ! grep -qE '^BREVO_API_KEY=.+' .env; then
  echo "Emails are off: set BREVO_API_KEY in deploy/.env (see deploy/README.md)."
fi

# The AI server creator uses Claude; see deploy/README.md.
if ! grep -q '^ANTHROPIC_API_KEY=' .env; then
  cat >> .env <<'ENV'
# From console.anthropic.com → API keys. Without it the AI creator is hidden.
ANTHROPIC_API_KEY=
# Which Claude model picks servers, and how often it may be used.
AI_MODEL=claude-haiku-5-5
AI_DAILY_LIMIT=10
AI_MONTHLY_LIMIT=1000
ENV
fi
# A key added as a new line below the empty one: the empty one goes, so it can't win.
if grep -qE '^ANTHROPIC_API_KEY=.+' .env && grep -qE '^ANTHROPIC_API_KEY=$' .env; then
  sed -i '/^ANTHROPIC_API_KEY=$/d' .env
fi
# The creator now only previews a pick before the paid assistant: the cheap model is enough.
sed -i 's/^AI_MODEL=claude-opus-5-5$/AI_MODEL=claude-haiku-5-5/' .env
if ! grep -qE '^ANTHROPIC_API_KEY=.+' .env; then
  echo "The AI creator is off: set ANTHROPIC_API_KEY in deploy/.env (see deploy/README.md)."
fi

# The help chat bot (OpenBot); see deploy/README.md.
if ! grep -q '^OPENBOT_WEBHOOK_URL=' .env; then
  cat >> .env <<'ENV'
# The OpenBot routine's webhook address and signing secret. With both set, the
# bot can be switched on in Admin > Czat.
OPENBOT_WEBHOOK_URL=
OPENBOT_WEBHOOK_SECRET=
ENV
fi
if ! grep -q '^SUPPORT_BOT=' .env; then
  cat >> .env <<'ENV'
# The bot built into the site: gemini (free key from aistudio.google.com in
# GEMINI_API_KEY) or claude (uses ANTHROPIC_API_KEY). It answers when OpenBot
# isn't set up, can't take a question or hasn't answered within a minute.
SUPPORT_BOT=
GEMINI_API_KEY=
ENV
fi

# CurseForge mod packs on the home page and in the panel; see deploy/README.md.
if ! grep -q '^CF_API_KEY=' .env; then
  cat >> .env <<'ENV'
# From console.curseforge.com, in single quotes (the key contains $).
# Without it CurseForge packs are hidden.
CF_API_KEY=
ENV
fi
if ! grep -qE '^CF_API_KEY=.+' .env; then
  echo "CurseForge packs are off: set CF_API_KEY in deploy/.env (see deploy/README.md)."
fi

# paysafecard through CashBill (src/lib/cashbill.ts); see deploy/README.md.
if ! grep -q '^CASHBILL_SHOP_ID=' .env; then
  cat >> .env <<'ENV'
# From the CashBill panel (payment point, Web Service): its id and key, in
# single quotes. Without them the paysafecard button is hidden.
CASHBILL_SHOP_ID=
CASHBILL_SECRET=
ENV
fi

# The Discord bot (src/lib/discord.ts); see deploy/README.md.
if ! grep -q '^DISCORD_APP_ID=' .env; then
  cat >> .env <<'ENV'
# From discord.com/developers/applications. Without them the bot is off.
DISCORD_APP_ID=
DISCORD_PUBLIC_KEY=
DISCORD_BOT_TOKEN=
ENV
fi

# Mcoins sold on /mcoiny (src/lib/mcoins.ts): the own network's core plugin takes
# them with this key (its plugins/MchostingCore/config.yml, mcoins.key). Made once.
if ! grep -qE '^MCOIN_SERVER_KEY=.+' .env; then
  sed -i '/^MCOIN_SERVER_KEY=/d' .env
  echo "MCOIN_SERVER_KEY=$(openssl rand -hex 24)" >> .env
  echo "Made the mcoin key: copy it from deploy/.env (MCOIN_SERVER_KEY) into the network's MchostingCore config.yml."
fi

# Films for TikTok and YouTube are put on the site for a short while with this key,
# so Metricool can fetch them (src/lib/promoFiles.ts). Made once.
if ! grep -qE '^PROMO_FILES_KEY=.+' .env; then
  sed -i '/^PROMO_FILES_KEY=/d' .env
  echo "PROMO_FILES_KEY=$(openssl rand -hex 32)" >> .env
  echo "Made the key for uploading films (PROMO_FILES_KEY in deploy/.env); see deploy/README.md."
fi

# Phone notifications from the installed app (Web Push) are signed with this
# key pair. Made once; changing it later would cut off every subscribed phone.
if ! grep -qE '^VAPID_PUBLIC_KEY=.+' .env; then
  sed -i '/^VAPID_PUBLIC_KEY=/d; /^VAPID_PRIVATE_KEY=/d' .env
  key=$(mktemp)
  openssl ecparam -name prime256v1 -genkey -noout -out "$key"
  b64url() { base64 -w0 | tr '+/' '-_' | tr -d '='; }
  {
    echo "# Keys for phone notifications; keep them unchanged."
    echo "VAPID_PUBLIC_KEY=$(openssl ec -in "$key" -pubout -outform DER 2>/dev/null | tail -c 65 | b64url)"
    # The 32-byte private number sits after a 7-byte header in the key's DER form.
    echo "VAPID_PRIVATE_KEY=$(openssl ec -in "$key" -outform DER 2>/dev/null | head -c 39 | tail -c 32 | b64url)"
  } >> .env
  rm -f "$key"
  echo "Made the key pair for phone notifications."
fi

echo "Building and starting (the first build takes a few minutes)..."
docker compose up -d --build
# Caddy reads its Caddyfile only when it starts.
docker compose restart caddy >/dev/null
docker compose ps

# Each build leaves the previous site and agent images and their build cache
# behind (several GB per update). Drop the leftovers; worlds and backups live
# in volumes and the Minecraft images are in use, so neither is touched.
echo "Removing leftovers from earlier builds..."
docker image prune -f >/dev/null
docker builder prune -f >/dev/null
docker system df
