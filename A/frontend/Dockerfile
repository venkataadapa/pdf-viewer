# Frontend: build with Vite, serve the static build via `vite preview`.
FROM node:20-alpine

WORKDIR /app

# Install deps first for layer caching (T0.3).
COPY package*.json ./
RUN npm ci

# App source.
COPY . .

# VITE_API_BASE is a BUILD-TIME variable — the browser calls this host directly.
# CORS_ORIGIN on the backend must equal the browser origin (http://localhost:4173), not a service name.
ARG VITE_API_BASE=http://localhost:8000
ENV VITE_API_BASE=$VITE_API_BASE
RUN npm run build

EXPOSE 4173
# preview.allowedHosts:true is set in vite.config.ts so the compose service name resolves.
CMD ["npm", "run", "preview", "--", "--host", "0.0.0.0", "--port", "4173"]
