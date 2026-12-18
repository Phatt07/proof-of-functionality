// A page that is hard to film: a strict Content-Security-Policy, a login, and a modal dialog.
import { createServer } from "node:http";

createServer((req, res) => {
  const html = (body) => res.writeHead(200, { "content-type": "text/html", "content-security-policy": "default-src 'self'; img-src data:" })
    .end(`<!doctype html><title>Strict</title><link rel="icon" href="data:,"><body>${body}<script src="/app.js"></script>`);
  if (req.url === "/app.js") return res.writeHead(200, { "content-type": "text/javascript" })
    .end(`document.getElementById("open")?.addEventListener("click", () => document.querySelector("dialog").showModal())`);
  if (req.method === "POST") return req.resume().on("end", () => res.writeHead(303, { location: "/in" }).end());
  if (req.url === "/in") return html("<h1>Welcome</h1><button id=open>Details</button><dialog>Modal details</dialog>");
  html("<form method=post><label>Password <input type=password name=p></label><button>Log in</button></form>");
}).listen(process.env.PORT, "127.0.0.1");
