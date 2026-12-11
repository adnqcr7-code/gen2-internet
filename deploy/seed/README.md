# Run the GEN2 seed

On a fresh Ubuntu 24.04 server with a domain pointing at it:

```bash
git clone https://github.com/adnqcr7-code/gen2-internet.git
sudo bash gen2-internet/deploy/seed/install.sh seed.example.org
```

That installs Node + Caddy (auto-HTTPS), builds GEN2, and runs the node
as a systemd service with an empty store and abuse caps
(8 MiB/publish, 50 GiB / 200k items total). Open ports 80 + 443 in the
cloud firewall (Oracle: VCN security list + host iptables).

Verify from anywhere: `curl https://seed.example.org/health`
