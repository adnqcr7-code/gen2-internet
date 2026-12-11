# GEN2 public seed node — plan

Goal: one always-on, **empty** public node anyone can join. It is a
doorway, not an owner: it holds no special content, cannot forge names
or posts (signatures), and the network keeps working if it dies —
new nodes just need any other known peer.

## Hosting choice (pick one)

| Option | Cost | Notes |
|---|---|---|
| Oracle Cloud Always Free (ARM 2 OCPU / 12 GB, 200 GB disk, 10 TB/mo) | $0 | Needs account + card for verification (not charged unless upgraded). Idle instances can be reclaimed; capacity sometimes unavailable. |
| Hetzner CX22 (2 vCPU / 4 GB / 40 GB, 20 TB/mo) | ~€4.50/mo incl. VAT | Boring and reliable. EU locations at that price. |
| Home machine + tunnel | $0 | Only while the machine is on; home IP exposed via tunnel. Fine for a first test, not a public doorway. |

Recommendation: start on Oracle free; move to Hetzner if signup or
capacity blocks. Either way the setup below is identical.

## Setup steps

1. **Server**: Ubuntu 24.04, Node 22+, clone repo, `npm install && npm run build`.
2. **Domain**: point a subdomain (e.g. `seed.<domain>`, or a free
   DuckDNS name to start) at the server IP.
3. **HTTPS**: Caddy reverse proxy in front of the node
   (`seed.example.org { reverse_proxy 127.0.0.1:4545 }`) — automatic
   certificates. Peers only ever talk HTTPS to the seed.
4. **Run as a service** (systemd, restart always):
   - `GEN2_PORT=4545`
   - `GEN2_STORE_DIR=/var/lib/gen2`
   - `GEN2_SELF_URL=https://seed.example.org`
   - `GEN2_GOSSIP_MS=30000`
   - empty store: no seeded content, by design.
5. **Abuse caps before opening the door**: publish rate limit (already
   in bridge), storage quota env, max publish size, Caddy request-size
   limit. Open ≠ unprotected.
6. **Bake the seed into clients**: default `GEN2_PEERS` / UI default
   node URL points at the seed, so joining = run one command or open
   the page. Manual peer addressing stays available forever (L-13).
7. **Verify like a stranger**: fresh node with only the seed address
   joins, publishes, a second fresh node finds it by search/name;
   kill the seed, confirm the two nodes still talk.
8. **Watch it**: `/health` uptime check, disk usage alert, state.json
   backup. Add a second seed in another region once real users exist.

## What the seed is NOT

- Not a registrar: names are `<did>/<name>`, owned by keys.
- Not a feed: no ranking beyond transparent search (L-19/L-20).
- Not required forever: any peer list works; seeds are replaceable.

## Blocked on

- Adnan's hosting pick + account signup (his card/identity).
- Domain choice (or free DuckDNS name to start).
- Pushing current local work (persistence/search/UI) so the server
  runs the same code.
