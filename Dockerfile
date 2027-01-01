FROM node:26.15.1-bookworm-slim AS build
WORKDIR /app
ARG SHOPIFY_APP_URL
ENV SHOPIFY_APP_URL=$SHOPIFY_APP_URL
RUN npm install -g pnpm@10.6.3
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm graphql:codegen && pnpm build

FROM node:26.15.1-bookworm-slim
WORKDIR /app
RUN npm install -g pnpm@10.6.3
ENV NODE_ENV=production
COPY --from=build --chown=node:node /app /app
USER node
EXPOSE 3000
CMD ["pnpm","start"]
