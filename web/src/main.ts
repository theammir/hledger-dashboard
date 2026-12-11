import { mount } from "svelte";
import App from "./App.svelte";
import { showError } from "./lib/toast.svelte.ts";

// The web's global error handler (ADR 0026), the counterpart of the server's
// app.onError: an action that fails shows a toast with its process id. Components
// catch only to keep their own state right, and mark it with `// Caught:`.
addEventListener("unhandledrejection", (event) => {
  event.preventDefault();
  showError(event.reason);
});
addEventListener("error", (event) => {
  showError(event.error ?? event.message);
});

const target = document.getElementById("app");
if (!target) throw new Error("#app element missing from index.html");

export default mount(App, { target });
