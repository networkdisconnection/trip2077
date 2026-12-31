# Forwarding to PocketBase, shared by the /api/ and /_/ locations in trip2077.conf. Follows
# PocketBase's "Going to production" example. Not a *.conf file, so the image does not load
# it on its own.
proxy_pass $pocketbase;
proxy_http_version 1.1;
proxy_set_header Connection '';
proxy_read_timeout 360s;            # realtime (SSE) connections stay open
proxy_set_header Host $host;
# the visitor's own address (trip2077.conf $trip_client_ip: CF-Connecting-IP only from the Cloudflare
# tunnel); PocketBase trusts this header alone (settings.trustedProxy, pb_migrations)
proxy_set_header X-Real-IP $trip_client_ip;
proxy_set_header CF-Connecting-IP "";
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Forwarded-Proto $scheme;
client_max_body_size 10M;           # photo uploads (PocketBase itself allows 5 MB per photo)

# The security and cache headers come from the server block (trip2077.conf); drop
# PocketBase's own versions so every response carries exactly one of each.
proxy_hide_header Cache-Control;
proxy_hide_header Content-Security-Policy;
proxy_hide_header X-Frame-Options;
proxy_hide_header X-Content-Type-Options;
proxy_hide_header X-XSS-Protection;
proxy_hide_header Cross-Origin-Opener-Policy;
# Same-origin only: no other site may read API responses from a visitor's browser.
proxy_hide_header Access-Control-Allow-Origin;
proxy_hide_header Access-Control-Allow-Credentials;
proxy_hide_header Access-Control-Allow-Headers;
proxy_hide_header Access-Control-Allow-Methods;
proxy_hide_header Access-Control-Expose-Headers;
proxy_hide_header Access-Control-Max-Age;
