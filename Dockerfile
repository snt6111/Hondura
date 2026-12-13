FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --omit=optional --no-audit --no-fund
COPY src ./src
COPY public ./public
COPY AGENTS.md README.md ./
# El mundo vive en el volumen montado en /data
ENV WORLD_FILE=/data/world.json PORT=8080
USER node
EXPOSE 8080
CMD ["node", "--max-old-space-size=320", "src/server.js"]
