FROM node:22-alpine
WORKDIR /app
RUN apk add --no-cache python3 make g++ postgresql-client
COPY package.json ./
RUN npm install
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && chown -R node:node /app
USER node
EXPOSE 4000
CMD ["node", "dist/server.js"]
