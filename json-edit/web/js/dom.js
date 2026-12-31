const logEl = document.getElementById("log");

export function log(message, cls) {
  const line = `[${new Date().toLocaleTimeString()}] ${message}`;
  if (logEl.textContent === "待機中…") {
    logEl.textContent = "";
  } else if (logEl.childNodes.length) {
    logEl.append("\n");
  }
  const span = document.createElement("span");
  if (cls) span.className = cls;
  span.textContent = line;
  logEl.appendChild(span);
  logEl.scrollTop = logEl.scrollHeight;
}

export function esc(value) {
  return String(value).replace(
    /[&<>"']/g,
    (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]
  );
}
