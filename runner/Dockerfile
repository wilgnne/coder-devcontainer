FROM docker:29-cli
RUN apk add --no-cache git openssh-client nodejs npm curl util-linux coreutils bash \
    && npm install -g @devcontainers/cli@0.93.0 jsonc-parser@3.3.1 \
    && npm cache clean --force
ENV NODE_PATH=/usr/local/lib/node_modules:/usr/lib/node_modules
RUN devcontainer --version && docker compose version && node -e 'require("jsonc-parser")'
COPY stop-orca.cjs seccomp.json run.sh config.cjs logs.cjs volumes.cjs /opt/coder/
ENTRYPOINT ["/bin/bash", "/opt/coder/run.sh"]
