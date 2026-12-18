import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const port = process.env.PORT ?? 4173;
const types = { html: "text/html", js: "text/javascript", css: "text/css" };

createServer(async (req, res) => {
  const name = req.url === "/" ? "index.html" : req.url.slice(1);
  if (!/^[\w-]+\.(html|js|css)$/.test(name)) return res.writeHead(404).end();
  try {
    const body = await readFile(new URL(`./public/${name}`, import.meta.url));
    res.writeHead(200, { "content-type": types[name.split(".").pop()] }).end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(port, "127.0.0.1", () => console.log(`Cart on http://localhost:${port}`));
