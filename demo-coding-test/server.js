import { createServer } from 'node:http';
import { theme } from './lib/theme.js';

process.loadEnvFile('.env');
const port = Number(process.env.PORT);
const products = [{ name: 'Mug', price: 9 }, { name: 'Notebook', price: 5 }, { name: 'Lamp', price: 30 }];

createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url === '/products') return res.end(JSON.stringify({ theme, products }));
  res.statusCode = 404;
  res.end('{"error":"not found"}');
}).listen(port, () => console.log(`Products API listening on port ${port}`));
