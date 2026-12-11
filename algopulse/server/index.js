require('dotenv').config();
const express = require('express');
const path = require('path');
const cors = require('cors');
const apiRouter = require('./routes/api');

const app = express();
const PORT = Number(process.env.PORT || 3001);
const HOST = process.env.HOST || '127.0.0.1';

if (process.env.ALGOPULSE_DESKTOP === '1') {
  const address = `${HOST}:${PORT}`;
  app.use((req, res, next) => {
    const origin = req.get('origin');
    if (req.get('host') !== address || (origin && origin !== `http://${address}`)) {
      return res.sendStatus(403);
    }
    next();
  });
} else {
  app.use(cors());
}
app.use(express.json({ limit: '1mb' }));

app.use('/api', apiRouter);
app.use(express.static(path.resolve(__dirname, '../client/dist')));

app.listen(PORT, HOST, () => {
  console.log(`AlgoPulse server listening on http://${HOST}:${PORT}`);
});
