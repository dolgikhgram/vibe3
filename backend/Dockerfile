# Official Playwright image — Node 20 + Chromium + all system deps pre-installed
FROM mcr.microsoft.com/playwright:v1.50.0-jammy

WORKDIR /app

# Install dependencies first (cached layer)
COPY package*.json ./
RUN npm install

# Install Playwright's bundled Chromium (version matched to installed playwright-core)
RUN npx playwright install chromium --with-deps

COPY . .

EXPOSE 4000

CMD ["node", "src/server.js"]
