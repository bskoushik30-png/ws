FROM node:22-bookworm-slim

# Install Chromium and fonts (Debian's chromium package pulls all required X11/NSS/ALSA deps)
RUN apt-get update && apt-get install -y \
  chromium \
  fonts-liberation \
  ca-certificates \
  xdg-utils \
  --no-install-recommends && rm -rf /var/lib/apt/lists/*

ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium \
    NODE_ENV=production

WORKDIR /app

COPY package.json ./
RUN npm install

COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev && mkdir -p /app/uploads /app/.wwebjs_auth

EXPOSE 4500
CMD ["node", "dist/index.js"]
