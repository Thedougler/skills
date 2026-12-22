# The image devcontainer.json builds: a base system, mise, and the system packages and tools the project declares for
# `mise run setup`. Add nothing here: a system package goes in mise.toml's [bootstrap.packages], a tool in its [tools].
# Context7: /jdx/mise, "Pre-install tools for devcontainers"
FROM mcr.microsoft.com/devcontainers/base:3.0.14-ubuntu26.04@sha256:e15941f70f26542ef9b0ef4bb64f88b8ecdfe8c3372e730ab6e405792805e742

COPY --from=ghcr.io/jdx/mise:2026.12.15@sha256:a91c955b883f6ea1f24d595685e2e5d5b59e5c664b90fa9145f309e596ce16e2 /usr/local/bin/mise /usr/local/bin/mise

# A Coder workspace rebuilds the home directory at every start, so the tools go in the image, in a layer that is
# rebuilt only when a file that pins them changes. All but mise.toml are optional: mise reads a version file when
# mise.toml names its tool in `idiomatic_version_file_enable_tools`.
WORKDIR /opt/toolchain
COPY .config/mise ./.config/mise
COPY mise.toml mise.loc[k] .node-versio[n] .nvmr[c] .python-versio[n] .ruby-versio[n] .go-versio[n] rust-toolchain.tom[l] global.jso[n] package.jso[n] ./
ENV MISE_TRUSTED_CONFIG_PATHS=/workspaces:/opt/toolchain
# direct: setup installs into the home directory, and these go in the system directory.
RUN mise bootstrap packages apply --yes && mise install --system --include-task-tools --yes && mise reshim --system \
  && rm -rf /var/lib/apt/lists/*
# In a layer of its own: a browser's libraries follow the locked version of its package. mise.toml is here again because
# envbuilder, unlike Docker, fails a COPY that finds no file, and a project may have no lockfile.
COPY mise.toml package-lock.jso[n] npm-shrinkwrap.jso[n] pnpm-lock.yam[l] yarn.loc[k] bun.loc[k] uv.loc[k] ./
RUN mise run setup:system && rm -rf /var/lib/apt/lists/* /root/.npm

# The user's own shims come first: a tool a branch adds or bumps is installed in the home directory.
ENV PATH=/home/vscode/.local/share/mise/shims:/usr/local/share/mise/shims:$PATH

# envbuilder takes the user from here, not from devcontainer.json's remoteUser.
USER vscode
