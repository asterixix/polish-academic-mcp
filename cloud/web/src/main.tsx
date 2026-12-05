import { ErrorBoundary } from "@/components/ErrorBoundary";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

const preloadRetryKey = "pamcp-preload-retry";

window.addEventListener("vite:preloadError", (event) => {
  const now = Date.now();
  try {
    const lastRetry = Number(sessionStorage.getItem(preloadRetryKey));
    if (now - lastRetry < 30_000) return;
    sessionStorage.setItem(preloadRetryKey, String(now));
  } catch {
    return;
  }
  event.preventDefault();
  location.reload();
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
