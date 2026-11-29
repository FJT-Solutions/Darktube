FROM node:20-bookworm-slim AS base
ENV NODE_OPTIONS="--dns-result-order=ipv4first"
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN echo "precedence ::ffff:0:0/96  100" >> /etc/gai.conf
RUN npm install -g pnpm

# 1. Install dependencies
FROM base AS deps
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    make \
    g++ \
    ffmpeg \
    curl \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json yarn.lock* package-lock.json* pnpm-lock.yaml* ./
RUN pnpm i --no-frozen-lockfile

# 2. Build Next.js app
FROM base AS builder

# Configurando ARGs para que o Dokploy possa injetar variáveis no tempo de build
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ARG NEXT_PUBLIC_SITE_URL
ARG DATABASE_URL
ARG SUPABASE_SERVICE_ROLE_KEY
ARG GOOGLE_CLIENT_ID
ARG GOOGLE_CLIENT_SECRET
ARG YOUTUBE_API_KEY
ARG SMTP_HOST
ARG SMTP_PORT
ARG SMTP_USER
ARG SMTP_PASS

# Passando para ENV para o Next.js reconhecer (especialmente NEXT_PUBLIC_)
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL
ENV NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL
ENV DATABASE_URL=$DATABASE_URL
ENV SUPABASE_SERVICE_ROLE_KEY=$SUPABASE_SERVICE_ROLE_KEY
ENV GOOGLE_CLIENT_ID=$GOOGLE_CLIENT_ID
ENV GOOGLE_CLIENT_SECRET=$GOOGLE_CLIENT_SECRET
ENV YOUTUBE_API_KEY=$YOUTUBE_API_KEY
ENV SMTP_HOST=$SMTP_HOST
ENV SMTP_PORT=$SMTP_PORT
ENV SMTP_USER=$SMTP_USER
ENV SMTP_PASS=$SMTP_PASS

RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm run build

RUN mkdir -p .next/standalone/public
RUN cp -r public/* .next/standalone/public/ || true
RUN mkdir -p .next/standalone/.next/static
RUN cp -r .next/static/* .next/standalone/.next/static/ || true

# Copy complete playwright-core (including browsers.json omitted by Next standalone file tracer)
RUN cp -rL node_modules/playwright-core .next/standalone/node_modules/playwright-core || true
RUN for d in node_modules/.pnpm/playwright-core*/node_modules/playwright-core; do \
      if [ -d "$d" ]; then mkdir -p ".next/standalone/$d" && cp -r "$d"/* ".next/standalone/$d"/; fi; \
    done

# Download yt-dlp NIGHTLY build (latest anti-bot patches for datacenter IPs)
RUN curl -L https://github.com/yt-dlp/yt-dlp-nightly-builds/releases/latest/download/yt-dlp_linux -o .next/standalone/yt-dlp
RUN chmod a+rx .next/standalone/yt-dlp

# 3. Production runner
FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

# Install runtime dependencies required by the application
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    python3 \
    python3-pip \
    python-is-python3 \
    ca-certificates \
    openssl \
    libatomic1 \
    && rm -rf /var/lib/apt/lists/*

# Install python dependencies for pytubefix, requests, playwright, psycopg2-binary, python-dotenv, edge-tts
# instagrapi + google-* are needed by scripts/social-uploader (Instagram and YouTube uploaders)
RUN pip3 install --no-cache-dir --break-system-packages pytubefix requests playwright psycopg2-binary python-dotenv edge-tts opencv-python-headless numpy \
    "instagrapi>=3.2.22" google-api-python-client google-auth google-auth-oauthlib

# Install chromium and system dependencies for Playwright headless automation
RUN mkdir -p /ms-playwright \
    && python3 -m playwright install --with-deps chromium \
    && chmod -R 777 /ms-playwright

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

# Copy standalone output including the public and static copied inside .next/standalone
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./

# Ensure Node playwright-core exact Chromium revision is also present in /ms-playwright
RUN (node ./node_modules/playwright-core/cli.js install --with-deps chromium || node ./node_modules/.pnpm/playwright-core*/node_modules/playwright-core/cli.js install --with-deps chromium) \
    && chmod -R 777 /ms-playwright

# Copy scripts directory (social-uploader, remotion-server, etc.)
COPY --from=builder --chown=nextjs:nodejs /app/scripts ./scripts

# Create temporary directories and sessions directory with write permissions for nextjs user
RUN mkdir -p /app/tmp/videos /app/tmp/frames /app/scripts/social-uploader/sessions \
    && chmod -R 777 /app/tmp /app/scripts/social-uploader/sessions \
    && chown -R nextjs:nodejs /app/tmp /app/scripts/social-uploader/sessions

USER nextjs
EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"
# Add /app to PATH so yt-dlp and other local binaries are found
ENV PATH="/app:${PATH}"

CMD ["node", "server.js"]
