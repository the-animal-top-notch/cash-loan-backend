const express = require('express');
const cors = require('cors');
const config = require('./config');
const pool = require('./config/db');
const authRoutes = require('./routes/authRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');
const adminRoutes = require('./routes/adminRoutes');
const inquiryRoutes = require('./routes/inquiryRoutes');
const { errorHandler } = require('./middleware/validate');
const {
  apiLimiter,
  corsOptions,
  helmetMiddleware,
  assertSecurityConfig,
} = require('./middleware/security');
const { PUBLIC_ROOT } = require('./utils/fileSecurity');
const { authMiddleware } = require('./middleware/auth');
const { getSiteMaintenance } = require('./services/maintenanceSettingsService');
const { asyncHandler } = require('./middleware/validate');
const { serveProtectedUpload } = require('./middleware/fileAccess');

assertSecurityConfig();

const app = express();

app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(helmetMiddleware);
app.use(cors(corsOptions));
app.use(express.json({ limit: config.security.jsonBodyLimit }));
app.use(express.urlencoded({ extended: true, limit: config.security.jsonBodyLimit }));
app.use('/api', apiLimiter);

// Uploads are never publicly static — they require authenticated /api/files access.
app.use((req, res, next) => {
  if (req.path.startsWith('/uploads')) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required',
    });
  }

  next();
});

app.use(
  express.static(PUBLIC_ROOT, {
    index: false,
    setHeaders(res) {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=300');
    },
  })
);

app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ success: true, message: 'Cash loan API is running', database: 'connected' });
  } catch {
    res.status(503).json({ success: false, message: 'API running but database unavailable' });
  }
});

app.get('/api/files', authMiddleware, serveProtectedUpload);

app.get('/api/site-status', asyncHandler(async (req, res) => {
  const status = await getSiteMaintenance();
  res.json({ success: true, data: status });
}));

app.use('/api/auth', authRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api', inquiryRoutes);

app.use((req, res) => {
  res.status(404).json({ success: false, message: 'Route not found' });
});

app.use(errorHandler);

async function startServer() {
  try {
    await pool.query('SELECT 1');
    console.log('MySQL connected');
  } catch (err) {
    console.warn('Warning: Could not connect to MySQL. Start the database and run database/schema.sql');
    console.warn(err.message);
  }

  if (require.main === module) {
    app.listen(config.port, () => {
      console.log(`Cash loan API listening on http://localhost:${config.port}`);
    });
  }
}

startServer();

module.exports = app;
