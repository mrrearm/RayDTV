FROM node:22-slim

WORKDIR /app

# Install dependencies (including tsx for running server.ts and vite for building dist/)
COPY package.json ./
RUN npm install --legacy-peer-deps

# Copy project source and build static frontend bundle
COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080

CMD ["./node_modules/.bin/tsx", "server.ts"]
