# Content‑Security‑Policy (development only)
# Adjust for production when deploying

# Default policy allows local resources, blocks inline scripts
# and requires HTTPS for all connections.

script-src 'self';
object-src 'none';
connect-src 'self' ws://localhost:* https://**;
style-src 'self' 'unsafe-inline';
img-src 'self' data:;
fallback-src 'self';
