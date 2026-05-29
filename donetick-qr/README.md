# Donetick QR Generator

A small service that sits alongside Donetick and lets you:
- Generate printable QR codes per chore + per person
- Complete chores by scanning a QR code (no app needed, just a phone camera)

---

## Setup

### 1. Place this folder next to your docker-compose.yml

```
your-server/
├── docker-compose.yml       ← updated compose file
└── donetick-qr/             ← this project
    ├── Dockerfile
    ├── package.json
    ├── src/server.js
    └── public/index.html
```

### 2. Edit docker-compose.yml

Fill in these three values in the `donetick-qr` service:

```yaml
- SECRET_KEY=your_api_token_here    # from Donetick Settings → API Tokens
- BASE_URL=https://your-domain.com  # the public URL people will scan
```

> ⚠️ BASE_URL must be the public address of your server — this is what gets
> encoded into the QR codes. If you're on a local network, use your
> local IP e.g. http://192.168.1.100:3000

### 3. Start everything

```bash
docker compose up -d
```

---

## Generating QR Codes

1. Open **http://your-server:3000** in a browser
2. Click **Load from Donetick** to fetch your chores and circle members
3. Select which chores and members you want QR codes for
4. Click **Generate QR Codes**
5. Download individual PNGs or click **Print All** to print a sheet

---

## How Scanning Works

When someone scans a QR code:
1. Their phone camera opens the URL in a browser
2. The server sends a POST to Donetick's API marking that chore complete
   for that specific user
3. A simple success/failure page is shown

No app needed — works with any phone camera.

---

## API Endpoints

| Endpoint | Description |
|---|---|
| `GET /complete?chore={id}&user={id}` | Complete a chore (called by QR scan) |
| `GET /api/chores` | Proxy: list all chores |
| `GET /api/members` | Proxy: list circle members |
| `GET /api/qr?chore={id}&user={id}` | Generate a QR code as base64 PNG |
