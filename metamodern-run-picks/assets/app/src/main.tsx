import { createRoot } from "react-dom/client";
import "./fonts.css";
import "@/components/arc/foundation.css";
import "./styles.css";
import "./mocks.css";
import "./home.css";
import App from "./App";
import { start } from "./store";

// Follow the device setting if the shared Picks theme script has not loaded.
if (!(window as { viewerTheme?: unknown }).viewerTheme) {
  const root = document.documentElement;
  const dark = matchMedia("(prefers-color-scheme: dark)");
  const theme = () => { root.dataset.theme = dark.matches ? "dark" : "light"; };
  theme();
  dark.addEventListener("change", theme);
}

start();
createRoot(document.getElementById("root")!).render(<App />);
