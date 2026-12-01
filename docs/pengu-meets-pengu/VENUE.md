# Pengu Meets Pengu: venue network check

Venue Wi-Fi usually allows web traffic only, so run the relay as `wss://` on port **443**. The relay only forwards ciphertext and never sees keys or message text.

## Host the relay on 443

The relay itself listens on plain `ws://` (`PORT`, default 8787). Put a TLS proxy in front of it. Caddy fetches a certificate automatically:

```
# Caddyfile
relay.example.com {
    reverse_proxy 127.0.0.1:8787
}
```

```
PORT=8787 HOST=127.0.0.1 pnpm --filter @pengu/relay start   # or: npx tsx relay/src/main.ts
caddy run
```

Any host with a public name works: a small VM, Fly.io or Render (both terminate TLS on 443 for you), or a Cloudflare Tunnel pointed at `localhost:8787`.

## Check it from the venue, on the venue Wi-Fi

```
pnpm --filter @pengu/mcp-peer check:venue wss://relay.example.com
```

The check uses a throwaway random room and pairs nothing. It checks four steps in order:

1. DNS
2. WebSocket connect
3. one encrypted frame from A to B
4. one encrypted frame from B to A

Each line prints PASS or FAIL with a hint. The exit code is 0 for OK and 1 for not OK. It also warns if:

- the URL is not `wss://`
- the port is not 443
- a frame takes longer than 1.5 s

| Failing step | Likely cause | Fix |
|---|---|---|
| dns | The venue's DNS filters the name | Phone hotspot, or another host name |
| connect | The port is blocked or the TLS is wrong | Move the relay to 443 and check the certificate |
| frame | A proxy cuts the WebSocket | Phone hotspot |
| any step | No way through | Play the backup video ([DEMO_BACKUP.md](DEMO_BACKUP.md)) |

Plan B for a live demo: put both laptops on one phone hotspot and run the relay locally on the presenter laptop (`ws://<laptop-ip>:8787`). The check accepts `ws://` with a warning.

Run the check about 30 minutes before the slot and again just before going on stage.
