/**
 * Global error handler middleware. Catches errors thrown in async route handlers
 * (via express-async-errors or try/catch forwarding to next(err)) and responds
 * with a consistent JSON error shape.
 */
export default function errorHandler(err, _req, res, _next) {
  const statusCode = err.statusCode || 500;

  res.status(statusCode).json({
    message: err.message || 'Internal Server Error',
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
  });
};
