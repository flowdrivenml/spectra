// Serve the export under the GitHub project prefix, as Pages does.
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { basePath } from "../lib/site.mjs";

const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".gif": "image/gif",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml",
};
const port = Number(process.env.PORT ?? 4180);

createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, "http://x").pathname);
  let file = path.startsWith(basePath + "/")
    ? join("out", normalize(path.slice(basePath.length)))
    : "";
  if (file && existsSync(file) && statSync(file).isDirectory()) {
    if (!path.endsWith("/")) {
      response.writeHead(301, { location: path + "/" }).end();
      return;
    }
    file = join(file, "index.html");
  }
  const found = file && existsSync(file);
  if (!found) file = "out/404.html";
  response.writeHead(found ? 200 : 404, {
    "content-type": types[extname(file)] ?? "application/octet-stream",
  });
  createReadStream(file).pipe(response);
}).listen(port, "127.0.0.1", () =>
  console.log("http://127.0.0.1:" + port + basePath + "/"),
);
