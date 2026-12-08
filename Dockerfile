# The Nani voice agent (LiveKit Agents worker). `lk agent create` / `lk agent deploy` build this file
# (it must be the root Dockerfile). The web app's image is Dockerfile.web.
#   docker build -t nani-agent .
# glibc base (not alpine): Silero VAD and the turn detector run on onnxruntime-node.
FROM node:22-slim AS base
# The slim image has no system CA bundle; LiveKit's native room client needs it for TLS ("no native root CA
# certificates found" on the first Cloud deploy).
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production

FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci --include=dev

FROM base AS run
# Everything belongs to the "node" user, who also downloads the model files, so the running agent can read them.
COPY --chown=node:node --from=deps /app/node_modules ./node_modules
COPY --chown=node:node package.json tsconfig.json ./
COPY --chown=node:node agent ./agent
COPY --chown=node:node src/lib ./src/lib
COPY --chown=node:node src/data ./src/data
RUN chown node:node /app
USER node
# Fetch the VAD and turn-detector model files into the image, so a job starts without downloading them.
RUN npx tsx agent/main.ts download-files
CMD ["npx", "tsx", "agent/main.ts", "start"]
