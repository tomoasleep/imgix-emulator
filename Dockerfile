FROM node:24-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends fonts-liberation fonts-noto-cjk fonts-noto-color-emoji \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
RUN npm install --global pnpm@10.33.0
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --prod --frozen-lockfile
COPY src ./src
USER node
EXPOSE 8080
ENTRYPOINT ["node", "src/cli.ts", "--host", "0.0.0.0"]
CMD ["--config", "/config/imgix-emulator.yml"]
