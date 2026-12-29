const request = require('supertest');
const { createApp } = require('../src/app');

describe('notes api', () => {
  let app;

  beforeEach(() => {
    app = createApp();
  });

  it('answers the health check', async () => {
    const res = await request(app).get('/healthz');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('creates and reads a note', async () => {
    const created = await request(app).post('/api/notes').send({ text: 'buy milk' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ id: 1, text: 'buy milk' });

    const read = await request(app).get('/api/notes/1');
    expect(read.status).toBe(200);
    expect(read.body.text).toBe('buy milk');
  });

  it('rejects an empty note', async () => {
    const res = await request(app).post('/api/notes').send({ text: '   ' });
    expect(res.status).toBe(400);
  });

  it('deletes a note and then reports it gone', async () => {
    await request(app).post('/api/notes').send({ text: 'temp' });
    expect((await request(app).delete('/api/notes/1')).status).toBe(204);
    expect((await request(app).get('/api/notes/1')).status).toBe(404);
  });

  it('returns 404 for unknown routes', async () => {
    expect((await request(app).get('/nope')).status).toBe(404);
  });
});
