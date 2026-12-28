import { createServer } from 'node:http';

process.loadEnvFile('.env');
const port = Number(process.env.PORT);
const snacks = ['mince pie', 'gingerbread', 'clementine'];

createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url === '/snacks') return res.end(JSON.stringify(snacks));
  res.statusCode = 404;
  res.end('{"error":"not found"}');
}).listen(port, () => console.log(`Snack API listening on port ${port}`));
