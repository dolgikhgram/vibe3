import { useEffect, useState } from "react";
import { fetchStatus, setToken, uploadTrack } from "./api.js";

const DEFAULT_USER_ID = "default";

export default function App() {
  const [statusLoading, setStatusLoading] = useState(true);
  const [connected, setConnected] = useState(false);
  const [account, setAccount] = useState(null);
  const [errorText, setErrorText] = useState("");
  const [successUrl, setSuccessUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [tokenInput, setTokenInput] = useState("");
  const [datadomeInput, setDatadomeInput] = useState("");
  const [tokenBusy, setTokenBusy] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);
  const [form, setForm] = useState({
    title: "",
    description: "",
    sharing: "private",
    file: null
  });

  async function loadStatus() {
    setStatusLoading(true);
    try {
      const payload = await fetchStatus(DEFAULT_USER_ID);
      setConnected(Boolean(payload.connected));
      setAccount(payload.user || null);
    } catch {
      setConnected(false);
    } finally {
      setStatusLoading(false);
    }
  }

  useEffect(() => { void loadStatus(); }, []);

  async function onSetToken(event) {
    event.preventDefault();
    setErrorText("");
    const trimmed = tokenInput.trim();
    if (!trimmed) { setErrorText("Paste your oauth_token value"); return; }
    setTokenBusy(true);
    try {
      const result = await setToken({ token: trimmed, datadome: datadomeInput.trim(), userId: DEFAULT_USER_ID });
      setAccount(result.user);
      setConnected(true);
      setTokenInput("");
    } catch (error) {
      setErrorText(error.message || "Invalid token");
    } finally {
      setTokenBusy(false);
    }
  }

  async function onSubmit(event) {
    event.preventDefault();
    setErrorText("");
    setSuccessUrl("");
    if (!form.file) { setErrorText("Select mp3 file"); return; }
    if (!form.title.trim()) { setErrorText("Title is required"); return; }
    setBusy(true);
    try {
      const result = await uploadTrack({
        file: form.file,
        title: form.title,
        description: form.description,
        sharing: form.sharing,
        userId: DEFAULT_USER_ID
      });
      setSuccessUrl(result.permalink_url || "");
    } catch (error) {
      setErrorText(error.message || "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page">
      <section className="card">
        <h1>SoundCloud MP3 Uploader</h1>

        <div className="status-block">
          <span className={`badge ${connected ? "badge-ok" : "badge-off"}`}>
            {statusLoading ? "checking..." : connected ? `✓ ${account?.username || "connected"}` : "not connected"}
          </span>
          {connected && (
            <button className="btn btn-sm" onClick={() => setConnected(false)}>
              Change token
            </button>
          )}
        </div>

        {!connected && (
          <div className="token-block">
            <div className="instr-header">
              <strong>Step 1 — Paste your SoundCloud token</strong>
              <button
                className="btn-link"
                onClick={() => setShowInstructions(v => !v)}
              >
                {showInstructions ? "Hide instructions" : "How to get it?"}
              </button>
            </div>

            {showInstructions && (
              <ol className="instructions">
                <li>Открой <a href="https://soundcloud.com" target="_blank" rel="noreferrer">soundcloud.com</a> в Chrome и войди в аккаунт.</li>
                <li>Нажми <strong>F12</strong> → вкладка <strong>Application</strong> → <strong>Cookies</strong> → <code>https://soundcloud.com</code>.</li>
                <li>Найди cookie <strong><code>oauth_token</code></strong> — скопируй значение (выглядит как <code>2-123456-123456789-xxxx</code>).</li>
                <li>Найди cookie <strong><code>datadome</code></strong> — скопируй значение (длинная строка ~100 символов). Нужна для обхода защиты от ботов.</li>
                <li>Вставь оба значения ниже и нажми <strong>Сохранить</strong>.</li>
              </ol>
            )}

            <form className="form" onSubmit={onSetToken}>
              <label>
                oauth_token
                <input
                  type="text"
                  placeholder="2-123456-123456789-xxxxxxxxxxxx"
                  value={tokenInput}
                  onChange={e => setTokenInput(e.target.value)}
                />
              </label>
              <label>
                datadome cookie <span className="label-hint">(для обхода капчи)</span>
                <input
                  type="text"
                  placeholder="длинная строка из cookie datadome..."
                  value={datadomeInput}
                  onChange={e => setDatadomeInput(e.target.value)}
                />
              </label>
              <button className="btn" type="submit" disabled={tokenBusy}>
                {tokenBusy ? "Проверка..." : "Сохранить"}
              </button>
            </form>
          </div>
        )}

        {connected && (
          <form className="form" onSubmit={onSubmit}>
            <p className="step-label"><strong>Step 2 — Upload MP3</strong></p>
            <label>
              MP3 file
              <input
                type="file"
                accept=".mp3,audio/mpeg"
                onChange={e => setForm(p => ({ ...p, file: e.target.files?.[0] || null }))}
              />
            </label>
            <label>
              Title
              <input
                type="text"
                value={form.title}
                onChange={e => setForm(p => ({ ...p, title: e.target.value }))}
              />
            </label>
            <label>
              Description
              <textarea
                rows={3}
                value={form.description}
                onChange={e => setForm(p => ({ ...p, description: e.target.value }))}
              />
            </label>
            <label>
              Sharing
              <select
                value={form.sharing}
                onChange={e => setForm(p => ({ ...p, sharing: e.target.value }))}
              >
                <option value="private">private</option>
                <option value="public">public</option>
              </select>
            </label>
            <button className="btn" type="submit" disabled={busy}>
              {busy ? "Uploading..." : "Upload to SoundCloud"}
            </button>
          </form>
        )}

        {errorText && <p className="message error">{errorText}</p>}
        {successUrl && (
          <p className="message success">
            ✓ Uploaded:{" "}
            <a href={successUrl} target="_blank" rel="noreferrer">
              {successUrl}
            </a>
          </p>
        )}
      </section>
    </main>
  );
}
