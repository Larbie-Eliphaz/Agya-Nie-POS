# System architecture
AenexTech · Agya Nie POS

```mermaid
flowchart LR
  subgraph LAN[Shop network]
    D[Tills, phones, office PCs<br/>web browser]
    subgraph S[Server PC, Windows]
      C[Caddy<br/>HTTPS :443]
      A[Node.js + Express :4000<br/>React screens and /api]
      DB[(PostgreSQL<br/>localhost only)]
      F[Encrypted backups]
    end
    U[Pendrive]
  end
  P[Paystack API]
  G[Cloud storage via rclone<br/>not yet enabled]
  D -->|HTTPS| C --> A --> DB
  A --> F --> U
  F -.-> G
  A -->|start and verify payments| P
  D -.customer scans QR.-> P
```

- **Request flow:** browser → session cookie check → role check → SQL transaction → JSON.
- **Paystack:** no webhooks (the server is not public). The server verifies pending payments every 60 s.
- **Separation of duties:** sales sells and records returns, accounts handles money, admins approve.
- **Money and stock** are calculated from movement records, never typed in as totals.
- **Security:** Argon2id passwords, HttpOnly SameSite=Strict cookies, 30-minute idle and 12-hour limits,
  lockout after 5 failures, CSRF header, rate limiting, audit log, least-privilege database user.
