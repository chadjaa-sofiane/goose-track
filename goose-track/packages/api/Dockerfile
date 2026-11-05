# Dev image for the API (hot reload). Production uses the root Dockerfile.
FROM oven/bun:1.2.4

WORKDIR /app

COPY package.json .
RUN bun install

COPY . .

EXPOSE 3000

ENTRYPOINT ["sh", "/app/docker-entrypoint.sh"]
CMD ["bun", "run", "dev"]
