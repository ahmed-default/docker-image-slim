# docker-image-slim

![image-size](https://github.com/ahmed-default/docker-image-slim/actions/workflows/image-size.yml/badge.svg)

A small Notes API in Node.js, shipped in Docker two ways: a first-attempt Dockerfile and an optimized one. The point of the repo is the measurement, not the app. Every number below comes from [`.github/workflows/image-size.yml`](.github/workflows/image-size.yml) on GitHub Actions (linux/amd64), and the workflow prints the sizes and the `docker history` of both images so anyone can check them.

## The result

| image | download size | unpacked on disk | process runs as |
| --- | ---: | ---: | --- |
| naive: `node:20` full, single stage, `npm install` | 428.5 MB | 1256.7 MB | uid 0 (root) |
| multi-stage, same `node:20` base | 396.9 MB | 1116.5 MB | uid 1000 |
| multi-stage, `node:20-slim` | 71.6 MB | 204.5 MB | uid 1000 |
| multi-stage, `node:20-alpine` | **48.8 MB** | **141.0 MB** | uid 1000 (`node`) |

48.8 MB instead of 428.5 MB: 11.4% of the download, 11.2% of the disk size, about 8.8x smaller.

CI starts both the naive and the final image, checks that `GET /healthz` answers `{"status":"ok"}`, and prints the uid each one runs as. The run fails if the optimized image is ever bigger than the naive one or over 120 MB.

## Two sizes, because "image size" is two things

- **Download size**: `docker save IMAGE | gzip -6 | wc -c`. Roughly what a `docker pull` transfers.
- **Unpacked on disk**: `docker export` of a container created from the image.

On this runner `docker image inspect .Size` reported the compressed number (430.8 MB for the naive image, 49.0 MB for the alpine one), not the unpacked one, so the table uses the two explicit measurements instead of that field.

## The app

A Notes API: `GET /healthz`, and in-memory CRUD on `/api/notes`. Express, no database on purpose, five Jest tests. It exists to have something real to put in the image.

```
src/app.js       the express app factory
src/server.js    the entrypoint, closes the server on SIGTERM
test/            jest + supertest
Dockerfile       the first attempt, kept exactly as it was written
Dockerfile.optimized
.dockerignore
```

## The first Dockerfile

```dockerfile
FROM node:20
WORKDIR /app
COPY . .
RUN npm install
EXPOSE 3000
CMD ["node", "src/server.js"]
```

It works, and it is what most first attempts look like. Four things are wrong with it:

1. `node:20` is the full Debian image. Its own layers are bigger than the app by two orders of magnitude.
2. `npm install` installs dev dependencies and keeps the npm cache inside the layer.
3. `COPY . .` with no `.dockerignore` copies the tests and the docs into the image.
4. There is no `USER`, so the process runs as root.

## The optimized Dockerfile

```dockerfile
ARG RUNTIME_IMAGE=node:20-alpine

FROM ${RUNTIME_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund \
 && npm cache clean --force

FROM ${RUNTIME_IMAGE} AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "src/server.js"]
```

- Two stages: the compiler and the dev dependencies never reach the final image.
- `npm ci --omit=dev` installs only what production needs, from the lockfile, so the build is reproducible.
- The base is an `ARG` so the same file can be measured on three bases. Both stages use it, so `node_modules` is always built against the same libc as the runtime.
- Only `node_modules`, `package.json` and `src` are copied. No tests, no docs, no `.git`.
- `USER node` drops root. The `node` user already exists in the official images with uid 1000.
- The health check uses Node's own `fetch`, so it needs nothing installed in the image.

## What each change bought

Measured, one run, same runner:

| change | download | unpacked |
| --- | ---: | ---: |
| dev dependencies and npm cache removed, same `node:20` base | 428.5 → 396.9 MB (-31.6) | 1256.7 → 1116.5 MB (-140.2) |
| base `node:20` full → `node:20-slim` | 396.9 → 71.6 MB (-325.3) | 1116.5 → 204.5 MB (-912.0) |
| base `node:20-slim` → `node:20-alpine` | 71.6 → 48.8 MB (-22.8) | 204.5 → 141.0 MB (-63.5) |
| `.dockerignore` | at most 45.1 kB | at most 45.1 kB |
| `USER node` | 0 | 0 |
| `HEALTHCHECK` | 0 | 0 |

## docker history evidence

The biggest layers of the naive image (`docker history --no-trunc`):

| layer | uncompressed size |
| --- | ---: |
| Debian bookworm base | 133 MB |
| build tooling: gcc, make, ImageMagick, libpng, libpq, dev headers | 619 MB |
| git, mercurial, subversion, ssh | 194 MB |
| node binary | 175 MB |
| `RUN npm install` | 167 MB |
| `COPY . .` (the whole app, tests and docs) | 45.1 kB |

The same for the final image:

| layer | uncompressed size |
| --- | ---: |
| alpine minirootfs | 9.11 MB |
| node, npm and the `node` user | 130 MB |
| yarn | 5.48 MB |
| `COPY node_modules` | 4.75 MB |
| `COPY src` | 20.5 kB |
| `COPY package.json` | 12.3 kB |

`docker history` reports uncompressed layer sizes, so they do not sum to the download size. They are here to show where the weight is: in the base image, not in the application.

## What did not help

Being straight about the parts that did not pay off:

- **The base image, not the dependencies, was the win.** Removing dev dependencies and the npm cache saved 31.6 MB of download on the same base. Changing the base saved 325.3 MB. If you can only change one thing, change the base.
- **`.dockerignore` did nothing for size here.** The entire application layer of the naive image is 45.1 kB, so excluding tests and docs cannot save more than that. It still earns its place: it keeps the build context small and stops a test edit from invalidating the application layer.
- **`NODE_ENV=production` alone shrinks nothing.** `npm ci --omit=dev` is what drops the dev dependencies. `NODE_ENV` is set for runtime behaviour.
- **Alpine versus Debian slim is 22.8 MB, not a revolution.** It is worth it for a pure JavaScript app like this one. With native modules the musl/glibc difference can cost you a rebuild and sometimes size, which is why the base is a build argument and the dependency stage uses the same base as the runtime.

## Run it

```bash
docker build -f Dockerfile.optimized -t notes .
docker run --rm -p 3000:3000 notes
curl http://localhost:3000/healthz
```

```bash
npm ci
npm test
```

Measure it yourself:

```bash
docker save notes | gzip -6 -c | wc -c
docker create notes | xargs docker export | wc -c
```

## Next

- Distroless, or copy only the `node` binary into an empty base, to get under the alpine base itself.
- `docker buildx build --platform linux/amd64,linux/arm64` for multi-arch images.
- hadolint and trivy in CI, and sign the image with cosign.
