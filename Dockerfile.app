# PaperBuild full-stack image: Node app + real TeX Live compilation.
# Split deployment: frontend + lightweight API stay on Vercel; this image
# runs ONLY as the Railway compile worker (see PAPERBUILD_REMOTE_COMPILE_URL
# on Vercel). Sized to fit a 512 MB RAM ceiling: minimal TeX Live subset
# (no texlive-full) and Node's heap capped so pdflatex/biber child
# processes keep the remaining memory headroom.
FROM node:22-bookworm-slim

# Minimal TeX Live subset for multi-pass thesis builds
RUN apt-get update \
  && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    latexmk \
    texlive-latex-base \
    texlive-latex-recommended \
    texlive-latex-extra \
    texlive-fonts-recommended \
    texlive-science \
    texlive-bibtex-extra \
    biber \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --include=dev

COPY . .

# Vite bakes VITE_* values in at build time — pass them as build args
# (compose reads them from your .env on the host; never commit .env).
ARG VITE_SUPABASE_URL=""
ARG VITE_SUPABASE_ANON_KEY=""
ARG VITE_GOOGLE_DRIVE_API_URL=""
ARG VITE_GOOGLE_DRIVE_UPLOAD_API_URL=""
ARG VITE_FIREBASE_API_KEY=""
ARG VITE_FIREBASE_AUTH_DOMAIN=""
ARG VITE_FIREBASE_PROJECT_ID=""
ARG VITE_FIREBASE_STORAGE_BUCKET=""
ARG VITE_FIREBASE_MESSAGING_SENDER_ID=""
ARG VITE_FIREBASE_APP_ID=""

RUN npm run build

ENV NODE_ENV=production
# Cap Node's heap so ~300 MB stays free for pdflatex/biber child processes
# inside the 512 MB container (Railway compile worker).
ENV NODE_OPTIONS=--max-old-space-size=192
ENV PORT=3000
EXPOSE 3000

CMD ["./node_modules/.bin/tsx", "server.ts"]
