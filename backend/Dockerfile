# --- build -----------------------------------------------------------------
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
# Reproducible install when a lockfile is present; plain install otherwise.
RUN if [ -f package-lock.json ]; then npx -y npm@11 ci; else npx -y npm@11 install; fi
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN npm run build && npx -y npm@11 prune --omit=dev

# --- runtime ---------------------------------------------------------------
FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
