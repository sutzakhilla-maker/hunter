# OSM specialist integration

Hunter can run [OSM](https://github.com/Limbo0x01/osm) as a secondary source-review engine for public GitHub repository audits.

## Runtime

- The OSM binary is built into a separate `hunter-osm` image from upstream commit `59bd7d8958e8dc830a7ffc6996e0665e9cc06e94`.
- The worker starts one disposable OSM container per repository audit.
- Only the prepared snapshot is mounted, read-only, at `/target`. The container receives no Docker socket, GitHub token, Supabase key, Blob token, Neon URL, or Hunter worker credentials.
- The OSM process uses the same first-choice OpenAI-compatible model endpoint selected by Hunter's `llm_config.chat_config()`. The selected model key is passed only to the OSM process; OSM's Bubblewrap review jail starts repository commands with a clean environment and no network.
- OSM's output is appended to Hunter's report as **unverified source-review leads**. Hunter's native engine remains responsible for independent analysis and local reproduction. OSM claims are never promoted to confirmed findings by this integration.

The OSM image uses a separate Docker container with a read-only root filesystem, read-only target mount, temporary HOME and /tmp, dropped Linux capabilities, no-new-privileges, and no Docker socket. The container's outer network is used only by OSM's model client; OSM's source-review command jail is configured with networking disabled. The runtime relaxes Docker's default seccomp/AppArmor profiles only so Bubblewrap can establish its nested namespaces; it does not use privileged mode or add capabilities. If the host kernel or user-namespace policy prevents Bubblewrap from starting, OSM fails closed and Hunter's native audit continues.

## Configuration

- `HUNTER_OSM_ENABLED=true` enables the specialist (default).
- `HUNTER_OSM_ENABLED=false` disables it without affecting Hunter-native audits.
- `HUNTER_OSM_IMAGE` overrides the image tag (default `hunter-osm:latest`).

The compose worker depends on the OSM image build service, so `docker compose up -d worker` builds the image before starting the worker. After changing the pinned OSM revision or Dockerfile, rebuild with:

```sh
docker compose build osm-image
docker compose up -d --force-recreate worker
```

## Upstream

OSM is MIT-licensed. Its source is not copied into Hunter; the image builds the pinned upstream revision. The upstream license is included in the image at `/usr/share/doc/hunter-osm/LICENSE`.
