const express = require('express');

function createApp() {
  const app = express();
  const notes = new Map();
  let nextId = 1;

  app.use(express.json());

  app.get('/healthz', (req, res) => {
    res.json({ status: 'ok', uptime: process.uptime() });
  });

  app.get('/api/notes', (req, res) => {
    res.json([...notes.values()]);
  });

  app.post('/api/notes', (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text) {
      return res.status(400).json({ error: 'text is required' });
    }
    const note = { id: nextId++, text, createdAt: new Date().toISOString() };
    notes.set(note.id, note);
    return res.status(201).json(note);
  });

  app.get('/api/notes/:id', (req, res) => {
    const note = notes.get(Number(req.params.id));
    if (!note) {
      return res.status(404).json({ error: 'not found' });
    }
    return res.json(note);
  });

  app.delete('/api/notes/:id', (req, res) => {
    if (!notes.delete(Number(req.params.id))) {
      return res.status(404).json({ error: 'not found' });
    }
    return res.status(204).end();
  });

  app.use((req, res) => res.status(404).json({ error: 'not found' }));

  return app;
}

module.exports = { createApp };
