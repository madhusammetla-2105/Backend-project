const connectDB = require('../backend/src/config/db');
const app = require('../backend/src/app');

// All /api/* requests are routed here. Vercel's rewrite can pass the path
// as a query parameter, so retain the original Express API route if present.
module.exports = async function handler(req, res) {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/api/index' || url.pathname === '/api/index.js') {
      const route = url.searchParams.get('__trackerRoute');
      if (!route || route.length > 512 || route.split('/').some(p => p === '..' || p === '.')) {
        return res.status(404).json({ message: 'Route not found' });
      }
      url.pathname = '/api/' + route;
    }
    url.searchParams.delete('__trackerRoute');
    req.url = url.pathname + url.search;
    await connectDB();
  } catch (err) {
    // Configuration/DB error without leaking the database URI or credentials.
    console.error('Backend unavailable', { name: err.name });
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).json({ message: 'Backend unavailable. Check deployment configuration.' });
  }
  return app(req, res);
};

// Express owns JSON parsing; Multer needs the original multipart stream.
module.exports.config = { api: { bodyParser: false } };
