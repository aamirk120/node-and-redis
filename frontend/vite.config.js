import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Why host 0.0.0.0: Docker publishes container ports to your machine; binding only
// to localhost inside the container would reject external connections to :5173.
export default defineConfig({
  plugins: [react()],
  server: {
    host: "0.0.0.0",
    port: 5173,
    strictPort: true,
  },
});
