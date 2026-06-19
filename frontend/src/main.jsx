import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

/**
 * Phase 3: minimal shell so the frontend container builds and serves a page.
 * Dashboard controls (pay, concurrent, retries, logs) arrive in Phase 9.
 */
const api = import.meta.env.VITE_API_URL ?? "http://localhost:3000";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <main style={{ fontFamily: "system-ui", padding: "2rem", maxWidth: 640 }}>
      <h1>Distributed Payments Lab</h1>
      <p>
        Frontend container is up. API base from Vite env:{" "}
        <code>{api}</code>
      </p>
      <p>Full dashboard lands in Phase 9 (see PROJECT_ROADMAP.md).</p>
    </main>
  </StrictMode>,
);
