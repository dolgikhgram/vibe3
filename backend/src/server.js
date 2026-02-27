import cors from "cors";
import express from "express";
import multer from "multer";
import { config } from "./config.js";
import { SoundCloudClient } from "./soundcloud.js";
import { TokenStore } from "./tokenStore.js";

const app = express();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 500 * 1024 * 1024 }
});

app.use(cors({ origin: config.frontendUrl, credentials: false }));
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

const tokenStore = new TokenStore(config.tokenStorePath);
const soundCloud = new SoundCloudClient(tokenStore);

const DEFAULT_USER_ID = "default";

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});


app.post("/api/soundcloud/set-token", async (req, res, next) => {
  try {
    const userId = String(req.body.userId || DEFAULT_USER_ID);
    const token = String(req.body.token || "").trim();
    const datadome = String(req.body.datadome || "").trim();
    if (!token) {
      return res.status(400).json({ error: "Field 'token' is required" });
    }
    await soundCloud.setToken(userId, token, datadome);
    const me = await soundCloud.getMe(userId);
    return res.json({
      ok: true,
      user: { id: me.id, username: me.username, permalink_url: me.permalink_url }
    });
  } catch (error) {
    return next(error);
  }
});

app.get("/api/soundcloud/status", async (req, res) => {
  const userId = String(req.query.userId || DEFAULT_USER_ID);
  const token = await tokenStore.get(userId);
  if (!token?.accessToken) {
    return res.json({ connected: false });
  }

  try {
    const me = await soundCloud.getMe(userId);
    return res.json({
      connected: true,
      user: {
        id: me.id,
        username: me.username,
        permalink_url: me.permalink_url
      }
    });
  } catch {
    return res.json({ connected: false });
  }
});

app.post(
  "/api/soundcloud/upload",
  upload.single("file"),
  async (req, res, next) => {
    try {
      const userId = String(req.body.userId || DEFAULT_USER_ID);
      const title = String(req.body.title || "").trim();
      const description = String(req.body.description || "").trim();
      const sharing = String(req.body.sharing || "private");
      const file = req.file;

      if (!title) {
        return res.status(400).json({ error: "Field 'title' is required" });
      }
      if (!file) {
        return res.status(400).json({ error: "Field 'file' is required" });
      }

      const mime = String(file.mimetype || "").toLowerCase();
      const name = String(file.originalname || "").toLowerCase();
      const looksLikeMp3 = mime === "audio/mpeg" || name.endsWith(".mp3");
      if (!looksLikeMp3) {
        return res.status(400).json({ error: "Only mp3 file is supported" });
      }

      const track = await soundCloud.uploadTrack({
        userId,
        fileBuffer: file.buffer,
        fileName: file.originalname,
        title,
        description,
        sharing
      });

      return res.status(201).json({
        id: track.id,
        title: track.title,
        permalink_url: track.permalink_url,
        state: track.state
      });
    } catch (error) {
      return next(error);
    }
  }
);

app.use((error, _req, res, _next) => {
  // multer file size error
  if (error?.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({ error: "File too large (max 500 MB)" });
  }

  const status = Number(error?.response?.status || error?.status || 500);
  const remoteMessage =
    error?.response?.data?.error_description ||
    error?.response?.data?.message ||
    error?.response?.data?.error ||
    null;
  const message = remoteMessage || error.message || "Unknown error";

  console.error(`[error] status=${status} message=${message}`);
  res.status(status).json({ error: message });
});

app.listen(config.port, () => {
  console.log(`Backend listening on http://localhost:${config.port}`);
});
