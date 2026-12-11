# GEN2 From-Zero Roadmap

How the first internet was built, and how GEN2 rebuilds it from zero —
same layers, better rules.

**The rules (never change):** free forever, no ads, no tracking, no
data selling (SPEC L-23). Human-first, no AI feed/ranking (L-20).
Grow, don't scroll (L-24). For the next generation: keep the good
parts, remove the brainwashing.

## How they did it

| When | Layer | What happened |
|---|---|---|
| 1969 | Physical | ARPANET: 4 university computers wired together. First message crashed after "LO" (sending LOGIN). |
| 1970s | Transport | TCP/IP: the open rulebook. Every computer gets an IP address, data moves in packets, any network can join by speaking the rules. |
| 1983 | Naming | DNS: names (`example.com`) instead of numbers. Later became a rented, registrar-controlled system. |
| 1989 | Web | HTTP + HTML + browser (Tim Berners-Lee). The internet existed ~20 years before websites. |
| 1990s | Access | ISPs sold connections, cables spread, normal people joined. Then platforms, ads and tracking took over the top layer. |

Lesson: the internet is **layers**. Whoever controls a layer controls
everyone above it. GEN2 replaces them bottom-up where it matters,
starting from the top (where people actually live) down.

## Where GEN2 is

| Layer | Their version | GEN2 version | Status |
|---|---|---|---|
| Apps / feed | Platforms + algorithm + ads | Following + chronological calm feed, private local follows | ✅ built (L-24/L-25) |
| Web | HTTP sites on rented servers | Signed site manifests at signed names, served by any node | ✅ built (L-22) |
| Identity | Accounts companies own | Ed25519 key = you, signed publishing | ✅ built |
| Naming | DNS + registrars, rent forever | `<did>/<name>`, only your key can move it | ✅ built (L-16) |
| Discovery | Search engines + feeds | Gossip peer exchange, signed title/tag search | ✅ built (L-14/L-19) |
| Storage | One server owns the copy | Content-addressed, auto-replicated ×3 | ✅ built (L-15) |
| Local / offline | Nothing (internet or dead) | LAN broadcast discovery, works with zero internet | ✅ built (L-21, needs real-LAN test) |
| Transport | TCP/IP + HTTP | G2TP v1 over UDP (chunked, retrying, hash-verified); HTTP = browser door only | ✅ built (L-26) |
| Addressing / routing | IP addresses, ISPs route you | DHT: key = address, XOR routing, provider records | ✅ built (L-27) |
| Physical | Cables, towers, satellites | WiFi/LAN mesh first; cables are billion-dollar, last | 🔭 far |

## The stages from here

### Stage 1 — Empty public world (now)
One public seed node (empty doorway, owns nothing), anyone joins with
one command, builds sites, follows people. Blocked only on hosting
signup + domain (`docs/SEED-NODE-PLAN.md`).

### Stage 2 — Our own transport ✅
G2TP v1 built: GEN2-to-GEN2 over UDP, chunked + retrying, verified
by hash; HTTP is now just a compatibility door. Next within stage:
streaming/chunked video, congestion control, encryption.

### Stage 3 — Our own addressing (DHT) ✅
Built: Kademlia-style DHT over G2TP, provider records, bootstrap
from any peer. Next within stage: NAT relay for home users,
person/name lookup records, bucket refresh.

### Stage 4 — Platforms adapt
Video/channels, music, games publish on GEN2: free to watch, no
tracking, creators earn by voluntary support only (L-23). Apps are
replaceable; the network and your name are yours.

### Stage 5 — Physical independence
Neighborhood WiFi mesh, school/community nodes, long-range radio
links. If the old internet goes down or gets locked, GEN2 still runs
locally. Undersea cables/satellites only if the world adopts it —
that's a civilization project, not a repo feature.

## Honest limits

- A repo blowing up changes nothing; **people running nodes** does.
- Spam/abuse with no central moderator is unsolved — local choice
  (who you follow, what your node stores) is the current answer.
- Home NAT, key loss/recovery (OQ-13), and video scale are real
  engineering, in that order.
- Nothing here needs ads, tracking, or AI to work. If a feature
  does, it doesn't belong in GEN2.
