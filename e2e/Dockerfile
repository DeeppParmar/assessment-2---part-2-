FROM mcr.microsoft.com/playwright:v1.49.1-jammy
WORKDIR /e2e
COPY package.json ./
RUN npm install
COPY playwright.config.ts ./
COPY tests ./tests
CMD ["npx", "playwright", "test"]
