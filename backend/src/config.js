import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "..");

export const config = {
  port: Number(process.env.PORT || 4000),
  frontendUrl: process.env.FRONTEND_URL || "http://localhost:5173",
  soundCloud: {
    clientId: process.env.SC_CLIENT_ID || ""
  },
  tokenStorePath: path.resolve(
    projectRoot,
    process.env.TOKEN_STORE_PATH || "./data/tokens.json"
  )
};
