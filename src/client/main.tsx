import { render } from "preact";
import { App } from "./app";
import { lang } from "./i18n";
import "@fontsource/silkscreen/latin-400.css";
import "@fontsource/silkscreen/latin-700.css";
import "@fontsource/schibsted-grotesk/latin-500.css";
import "@fontsource/schibsted-grotesk/latin-700.css";
import "@fontsource/schibsted-grotesk/latin-800.css";
import "./style.css";

document.documentElement.lang = lang();
if (new URLSearchParams(location.search).get("record") === "1") {
  // Recording mode for promo videos: a table that plays itself (see record.tsx).
  void import("./record").then((m) => m.startRecording(document.getElementById("app")!));
} else {
  render(<App />, document.getElementById("app")!);
}
