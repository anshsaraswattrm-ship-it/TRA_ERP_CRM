const jwt = require('jsonwebtoken');
const User = require('../models/User');

const protect = async (req, res, next) => {
  let token;

  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
    try {
      token = req.headers.authorization.split(' ')[1];
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      
      req.user = await User.findById(decoded.id).select('-password');
      
      if (!req.user) {
        return res.status(401).json({ message: 'Not authorized, user not found' });
      }

      if (req.user.isActive === false) {
        return res.status(403).json({
          message: `Account deactivated${req.user.lastWorkingDay ? ` (Last Working Day: ${req.user.lastWorkingDay})` : ''}.`,
        });
      }

      return next(); // Yahan strictly return next()
    } catch (error) {
      console.error("Token verification failed:", error.message);
      return res.status(401).json({ message: 'Not authorized, token failed' });
    }
  }

  if (!token) {
    return res.status(401).json({ message: 'Not authorized, no token' });
  }
};

const adminOnly = (req, res, next) => {
  if (req.user && (req.user.role === 'Super Admin' || req.user.role === 'Founder and Director')) {
    return next();
  } else {
    return res.status(403).json({ message: 'Not authorized! This action requires Admin/Founder privileges.' });
  }
};

module.exports = { protect, adminOnly };