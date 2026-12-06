# Verification worker. Built from the repository root: docker build -f apps/worker/Dockerfile .
FROM node:24-slim
# The analyser reads the repositories it checks with git.
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY . .
RUN npm ci
ENV NODE_ENV=production
CMD ["npm", "run", "dev", "--workspace", "@unify/worker"]
