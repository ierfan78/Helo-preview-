// Browser builds use same-origin API. Native Capacitor builds call the deployed Render API.
window.HELO_API_BASE = window.location.protocol === "capacitor:"
  ? "https://helo-platform-bgz8.onrender.com"
  : "";
