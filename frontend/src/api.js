const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:4000";

export async function setToken({ token, datadome = "", userId = "default" }) {
  const response = await fetch(`${API_BASE}/api/soundcloud/set-token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token, datadome, userId })
  });
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.error || "Failed to set token");
  }
  return payload;
}

export async function fetchStatus(userId = "default") {
  const params = new URLSearchParams({ userId });
  const response = await fetch(
    `${API_BASE}/api/soundcloud/status?${params.toString()}`
  );
  if (!response.ok) {
    throw new Error("Failed to read connection status");
  }
  return response.json();
}

export async function fetchChromeDebugStatus() {
  const r = await fetch(`${API_BASE}/api/soundcloud/chrome-debug-status`);
  if (!r.ok) return { active: false };
  return r.json();
}

export async function startDebugChrome() {
  const r = await fetch(`${API_BASE}/api/soundcloud/start-debug-chrome`, { method: "POST" });
  const payload = await r.json();
  if (!r.ok) throw new Error(payload.error || "Failed to start Chrome debug");
  return payload;
}

export async function uploadTrack({
  file,
  title,
  description,
  sharing = "private",
  userId = "default"
}) {
  const form = new FormData();
  form.append("file", file);
  form.append("title", title);
  form.append("description", description || "");
  form.append("sharing", sharing);
  form.append("userId", userId);

  const response = await fetch(`${API_BASE}/api/soundcloud/upload`, {
    method: "POST",
    body: form
  });

  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.error || "Upload failed");
  }
  return payload;
}
