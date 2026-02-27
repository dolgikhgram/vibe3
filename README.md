# SoundCloud MP3 Uploader (React + Node)

This project implements:
- frontend on React,
- backend on Express,
- official SoundCloud OAuth2.1 + PKCE authorization,
- `mp3` upload endpoint that returns a SoundCloud track link.

No unofficial SoundCloud methods are used.

## Architecture

- `frontend/` - React app for connecting account and uploading `mp3`.
- `backend/` - REST API:
  - `GET /auth/soundcloud/start` - starts OAuth flow.
  - `GET /auth/soundcloud/callback` - OAuth callback.
  - `GET /api/soundcloud/status` - connection status.
  - `POST /api/soundcloud/upload` - uploads `mp3` and returns `permalink_url`.

## 1) SoundCloud setup

1. Open SoundCloud apps page and create app credentials.
2. Copy:
   - `client_id`
   - `client_secret`
3. Add redirect URI exactly:
   - `http://localhost:4000/auth/soundcloud/callback`

## 2) Backend setup

```bash
cd backend
cp .env.example .env
```

Fill `.env`:

```env
PORT=4000
FRONTEND_URL=http://localhost:5173
SC_CLIENT_ID=...
SC_CLIENT_SECRET=...
SC_REDIRECT_URI=http://localhost:4000/auth/soundcloud/callback
```

Install and run:

```bash
npm install
npm run dev
```

## 3) Frontend setup

```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

Open `http://localhost:5173`.

## 4) How to use

1. Click **Connect SoundCloud**.
2. Approve app access in SoundCloud.
3. Return to frontend.
4. Select `.mp3`, set title, click **Upload to SoundCloud**.
5. Receive `permalink_url` and open it.

## Acceptance checklist

- Account can be connected via OAuth.
- Upload endpoint accepts `multipart/form-data` with `file` + `title`.
- Backend returns JSON with `permalink_url`.
- Returned link opens the uploaded track in SoundCloud.

## API examples

### Upload

```bash
curl -X POST "http://localhost:4000/api/soundcloud/upload" \
  -F "title=Test upload" \
  -F "description=Uploaded from API" \
  -F "sharing=private" \
  -F "userId=default" \
  -F "file=@/absolute/path/to/file.mp3"
```

Expected response:

```json
{
  "id": 123456789,
  "title": "Test upload",
  "permalink_url": "https://soundcloud.com/...",
  "state": "processing"
}
```
