# Build stage
FROM node:20-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install

COPY tsconfig.json ./
COPY src/ ./src/

RUN npm run build

# Production stage
FROM node:20-alpine

RUN apk add --no-cache python3 make g++

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install --omit=dev && \
    apk del python3 make g++

COPY --from=builder /app/dist ./dist

VOLUME /app/data

ENV NODE_ENV=production
ENV DB_DIR=/app/data

CMD ["node", "dist/index.js"]
