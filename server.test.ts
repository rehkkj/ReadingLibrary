import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createApp } from './server.ts';

async function runTests() {
  const testDb = path.resolve(process.cwd(), 'storage', 'test_readinglibrary.db');
  if (fs.existsSync(testDb)) fs.unlinkSync(testDb);

  const { app, db } = createApp(testDb);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function req(p: string, opts: RequestInit = {}) {
    const res = await fetch(`${baseUrl}${p}`, opts);
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  }

  try {
    const nativeOriginRes = await fetch(`${baseUrl}/api/categories`, {
      headers: { Origin: 'https://localhost' },
    });
    assert.equal(nativeOriginRes.status, 200);
    assert.equal(nativeOriginRes.headers.get('access-control-allow-origin'), 'https://localhost');

    const preflightRes = await fetch(`${baseUrl}/api/publications`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://localhost',
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'authorization',
      },
    });
    assert.equal(preflightRes.status, 204);
    assert.equal(preflightRes.headers.get('access-control-allow-origin'), 'https://localhost');

    const untrustedOriginRes = await fetch(`${baseUrl}/api/categories`, {
      headers: { Origin: 'https://untrusted.example' },
    });
    assert.equal(untrustedOriginRes.headers.get('access-control-allow-origin'), null);

    // 1. Showcase publications seeded
    const listRes = await req('/api/publications');
    assert.equal(listRes.status, 200);
    assert.ok(listRes.data.publications.length >= 6, 'Should seed showcase publications');
    const sampleBookIds = ['pub_observatorio_norte', 'pub_chuva_shinjuku', 'pub_horizonte_orbital'];
    const sampleBooks = listRes.data.publications.filter((publication: { id: string }) =>
      sampleBookIds.includes(publication.id),
    );
    assert.equal(sampleBooks.length, 3, 'Should expose three example books without authentication');
    for (const id of sampleBookIds) {
      const sampleBook = await req(`/api/publications/${id}`);
      assert.equal(sampleBook.status, 200, `${id} should be readable without authentication`);
      assert.ok(sampleBook.data.pages.length > 0, `${id} should contain readable pages`);
    }

    // 2. Admin bootstrap (first-run)
    const status0 = await req('/api/auth/status');
    assert.equal(status0.data.needsAdminBootstrap, true);
    const adminBoot = await req('/api/auth/admin-bootstrap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Admin Principal', email: 'admin@readinglibrary.test', password: 'adminPassword123' }),
    });
    assert.equal(adminBoot.status, 200);
    assert.equal(adminBoot.data.user.role, 'admin');
    const adminToken = adminBoot.data.token;

    // 3. Admin updates Paid Plan price and capabilities
    const planUpdate = await req('/api/admin/plans/pro', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ priceMonthly: 39.9, aiMonthlyCredits: 100, allowAiManga: true }),
    });
    assert.equal(planUpdate.status, 200);
    const updatedPro = planUpdate.data.plans.find((p: { id: string }) => p.id === 'pro');
    assert.equal(updatedPro.priceMonthly, 39.9);
    assert.equal(updatedPro.aiMonthlyCredits, 100);

    // 4. Register regular user (LGPD required)
    const regNoLgpd = await req('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Maria Leitora', email: 'maria@test.com', password: 'password123', lgpdAccepted: false }),
    });
    assert.equal(regNoLgpd.status, 400);

    const regOk = await req('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Maria Leitora', email: 'maria@test.com', password: 'password123', lgpdAccepted: true }),
    });
    assert.equal(regOk.status, 201);
    const userToken = regOk.data.token;

    // 5. Password recovery flow
    const forgotRes = await req('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'maria@test.com' }),
    });
    assert.equal(forgotRes.status, 200);
    assert.ok(forgotRes.data.previewResetCode);

    const resetRes = await req('/api/auth/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'maria@test.com',
        code: forgotRes.data.previewResetCode,
        newPassword: 'newPassword456',
      }),
    });
    assert.equal(resetRes.status, 200);

    const loginRes = await req('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'maria@test.com', password: 'newPassword456' }),
    });
    assert.equal(loginRes.status, 200);
    const mariaToken = loginRes.data.token;

    // 6. Free user blocked from AI Story Studio
    const aiBlocked = await req('/api/ai/generate-story', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${mariaToken}` },
      body: JSON.stringify({ prompt: 'Uma história espacial sobre robôs bibliotecários.', format: 'livro' }),
    });
    assert.equal(aiBlocked.status, 403);
    assert.equal(aiBlocked.data.upgradeRequired, true);

    // 7. Malicious spoofed PDF upload blocked by magic-byte check
    const badForm = new FormData();
    badForm.append('file', new Blob([Buffer.from('MZ\x90\x00FAKE_EXE_PAYLOAD')]), 'virus.pdf');
    const badUpload = await req('/api/publications/upload', {
      method: 'POST',
      headers: { Authorization: `Bearer ${mariaToken}` },
      body: badForm,
    });
    assert.equal(badUpload.status, 400);

    // 8. Real TXT document upload, automatic pagination, progress sync, and LGPD export
    const goodForm = new FormData();
    const bookText = 'Capítulo 1\n\nEra uma vez uma biblioteca infinita construída dentro de um farol de pedra.\n\nCada folha virada revelava um novo continente.';
    goodForm.append('file', new Blob([bookText], { type: 'text/plain' }), 'Farol_de_Pedra.txt');
    const goodUpload = await req('/api/publications/upload', {
      method: 'POST',
      headers: { Authorization: `Bearer ${mariaToken}` },
      body: goodForm,
    });
    assert.equal(goodUpload.status, 201);
    const uploadedId = goodUpload.data.publication.id;

    const progRes = await req(`/api/publications/${uploadedId}/progress`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${mariaToken}` },
      body: JSON.stringify({ currentPage: 1, totalPages: 1 }),
    });
    assert.equal(progRes.status, 200);

    const exportRes = await req('/api/auth/export-data', {
      headers: { Authorization: `Bearer ${mariaToken}` },
    });
    assert.equal(exportRes.status, 200);
    assert.equal(exportRes.data.publications.length, 1);

    console.log('All ReadingLibrary integration tests passed!');
  } finally {
    server.close();
    db.close();
    if (fs.existsSync(testDb)) fs.unlinkSync(testDb);
  }
}

runTests().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});
