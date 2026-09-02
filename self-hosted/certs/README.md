# certs/

Put Supabase's CA certificate here:

    prod-ca-2021.crt

Download it from the Supabase dashboard:
Database → Settings → **SSL Configuration** → Download certificate

## What it is for

Supabase always sends its certificate during the TLS handshake. What was missing is the
**CA** — the issuer Node.js checks that certificate against. Supabase's CA is not in Node's
built-in trust store, which is why the connection failed with
`self-signed certificate in certificate chain` and had to be worked around with
**Ignore SSL Issues**.

This file is mounted read-only into the container and pointed at with `NODE_EXTRA_CA_CERTS`,
which adds it to Node's trust list. Then **Ignore SSL Issues** can be turned off and n8n
actually verifies who it is talking to.

## Is this a secret?

No. A CA certificate is public — it is the *issuer's* identity, not yours. It is safe to
commit, unlike `.env` or a workflow export.
