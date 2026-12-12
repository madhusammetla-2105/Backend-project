import jwt from 'jsonwebtoken';

/**
 * authenticateToken middleware: verifies the Bearer JWT in the Authorization header.
 * Attaches the decoded payload to req.user. Responds 401 when missing or invalid.
 */
export const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1]; // "Bearer <token>"

  if (!token) {
    return res.status(401).json({ message: 'Access token required' });
  }

  jwt.verify(token, process.env.JWT_SECRET, (err, user) => {
    if (err) {
      return res.status(403).json({ message: 'Invalid or expired token' });
    }
    req.user = user;
    next();
  });
};

/**
 * authorizeRoles(...roles) middleware: grants access only to listed roles.
 * Must be used AFTER authenticateToken so req.user is populated.
 */
export const authorizeRoles = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return res.status(403).json({ message: 'Forbidden: insufficient role' });
  }
  next();
};
