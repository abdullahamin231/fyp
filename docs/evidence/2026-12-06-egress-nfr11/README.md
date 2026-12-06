# Egress capture, NFR-11, 6 December 2026

Compose stack (`docker-compose.yml`) on one host. `tcpdump` in a sidecar sharing each
container's network namespace (`cap-tcpdump`, alpine with tcpdump installed beforehand so the
capture contains no package-install traffic). Destinations are counted per packet:
`gateway-web-destinations.txt`, `worker-destinations.txt`.

| Capture | What ran | External destinations |
|---|---|---|
| Gateway and web (one namespace), 170 s | The full scenario suite (28 tests) from the host, plus a page load | **None.** Only the Compose network, the host gateway and loopback |
| Worker, 90 s | Worker running with no model server; leftover verification jobs from the scenario workspaces | **One: a GitHub address (443)**, from `git clone` of the stand-in repository `acme/shop` that the analyser tries for each queued job (the worker log shows the failure, with the scenario's fake token). No model address, no other host |

What this shows: artifact content does not leave the deployment toward any model or other
service in these runs; the only outbound traffic is the analyser reading a repository from the
source (GitHub) it is configured for. DNS is the Docker resolver on 127.0.0.11.

What it does not show. The model path was not exercised: with no model server the worker
cannot send a packet to one, and the model client's address is a constant
(`127.0.0.1:11434`). The vendor calls of the web application were stubbed in the host's test
process, not made from the container. A run against real providers will contact Figma, Jira
and GitHub by design. The database is still the stack's own container here, but **storage
locality in the deployed configuration (managed Supabase, Vercel) is still not met**.
