# Dev image for the client (Vite dev server with hot reload).
FROM oven/bun:1.2.4

WORKDIR /app

COPY package.json .
RUN bun install

COPY . .

EXPOSE 5173

ENTRYPOINT ["sh", "/app/docker-entrypoint.sh"]
CMD ["bun", "run", "dev", "--host"]
