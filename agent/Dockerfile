# The Nani voice agent (LiveKit Agents worker). Build from the repo root:
#   docker build -f agent/Dockerfile -t nani-agent .
# glibc base (not alpine): Silero VAD and the turn detector run on onnxruntime-node.
FROM node:22-slim AS base
WORKDIR /app
ENV NODE_ENV=production

FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci --include=dev

FROM base AS run
COPY --from=deps /app/node_modules ./node_modules
COPY package.json tsconfig.json ./
COPY agent ./agent
COPY src/lib ./src/lib
COPY src/data ./src/data
# Fetch the VAD and turn-detector model files into the image, so a job starts without downloading them.
RUN npx tsx agent/main.ts download-files
USER node
CMD ["npx", "tsx", "agent/main.ts", "start"]
