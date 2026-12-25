import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource-variable/inter";
import "@fontsource-variable/fraunces";
// Arabic letters (OFL-1.1, bundled, no network); loaded only when Arabic text shows.
import "@fontsource-variable/noto-sans-arabic";
import "./design/index.css";
import "./screens/screens.css";
import App from "./App";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
