const errorHandler = (err, _req, res, next) => {
  if (res.headersSent) return next(err);
  let status = Number(err.statusCode || err.status || 500);
  if (err.name === 'ValidationError' || err.name === 'CastError' || err.type === 'entity.parse.failed') status = 400;
  if (err.code === 11000) status = 409;
  if (err.code === 'LIMIT_FILE_SIZE' || err.type === 'entity.too.large') status = 413;
  if (err.name === 'MulterError' && status === 500) status = 400;
  if (!Number.isInteger(status) || status < 400 || status > 599) status = 500;
  if (status >= 500) {
    // Don't print user input, request bodies, Mongo connection strings, tokens or stacks.
    console.error('Request failed', { name: err.name, code: typeof err.code === 'number' ? err.code : undefined });
  }
  const message = status >= 500 ? 'Internal server error' :
    status === 413 ? 'Request exceeds the upload or body size limit' :
    status === 409 && err.code === 11000 ? 'A matching record already exists' :
    err.type === 'entity.parse.failed' ? 'Invalid JSON' :
    err.name === 'ValidationError' || err.name === 'CastError' ? 'Invalid input' :
    err.message || 'Request failed';
  return res.status(status).json({ message });
};
module.exports = errorHandler;
