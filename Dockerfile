FROM node:26-alpine AS build

WORKDIR /usr/src/project

COPY . .

RUN npm ci --ignore-scripts && \
    npm run build && \
    npm prune --omit=dev --ignore-scripts

FROM node:26-alpine

WORKDIR /usr/src/project

ENV NODE_ENV=production

# Owned by root: the service writes only to WRITABLE_DIRECTORY_PATH.
COPY --from=build /usr/src/project ./

# Overridden by a mounted volume in a deployment (uid and gid 1000).
ENV WRITABLE_DIRECTORY_PATH=/data
RUN mkdir /data && chown node:node /data

USER node

EXPOSE 3000

HEALTHCHECK --interval=10s --timeout=5s --retries=5 --start-period=60s \
    CMD ["/bin/sh", "./entrypoint.sh", "healthcheck"]

ENTRYPOINT ["/bin/sh", "./entrypoint.sh"]
CMD ["messenger", "cli", "start"]
