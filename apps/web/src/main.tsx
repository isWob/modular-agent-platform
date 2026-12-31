import React from "react";
import { createRoot } from "react-dom/client";
import "./style.css";

function App() {
  return (
    <main>
      <p className="eyebrow">MODULAR AGENT RUNTIME</p>
      <h1>Agent Runtime 控制台</h1>
      <p className="status">开发骨架已启动，插件、会话和任务面板将在后续增量中接入。</p>
    </main>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("应用根节点不存在");
createRoot(root).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
