import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createVirtualCompanyServer } from '../src/app.js';
import { RealProjectWorkspace } from '../src/projectBuilder.js';
import { ProjectSandboxVerifier } from '../src/projectVerifier.js';

test('Board Directive Software Factory builds multi-file app, runs real node --test, saves CRM leads to SQLite, and exports ZIP', async () => {
  const tmpWorkspace = mkdtempSync(join(tmpdir(), 'avc-proj-'));
  const srv = createVirtualCompanyServer({
    dbPath: ':memory:',
    tickMs: 100,
    requireHumanBoardApproval: false,
    llmMode: 'offline_autopilot',
    workspaceDir: tmpWorkspace,
  });

  await new Promise<void>((resolve) => srv.httpServer.listen(0, resolve));
  const { port } = srv.httpServer.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const dirRes = await fetch(`${baseUrl}/api/directives`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Klinik Gigi Modern Portal',
        description: 'Portal reservasi pasien & kalkulator paket perawatan gigi.',
        priority: 'high',
        budgetUsd: 9500,
        createRealOutput: true,
      }),
    });
    assert.equal(dirRes.status, 201);
    const created = (await dirRes.json()) as {
      project: { slug: string; previewUrl: string } | null;
    };
    assert.ok(created.project, 'Expected real project attached to directive');
    const { slug, previewUrl } = created.project;

    // Advance simulation at 4x speed until all stages build and deploy live
    srv.simulation.updateControl({ speed: 4 });
    for (let i = 0; i < 240; i++) {
      srv.simulation.step(0.25);
      const prj = srv.simulation
        .getSnapshot()
        .projects.find((p) => p.slug === slug);
      if (prj?.stage === 'live' && prj.buildPassed) break;
    }

    // Explicitly invoke real verifier endpoint to ensure async verification settled
    const verifyRes = await fetch(`${baseUrl}/api/projects/${slug}/verify`, {
      method: 'POST',
    });
    assert.equal(verifyRes.status, 200);
    const verifiedProject = (await verifyRes.json()) as {
      stage: string;
      buildPassed: boolean;
      qaPassed: boolean;
      securityPassed: boolean;
      testSummary: string | null;
      gitRepo?: {
        initialized: boolean;
        defaultBranch: string;
        latestCommitSha: string | null;
        pullRequests: Array<{ status: string; branch: string }>;
      };
      files: Array<{ filename: string }>;
    };

    assert.equal(verifiedProject.stage, 'live');
    assert.equal(verifiedProject.buildPassed, true);
    assert.equal(verifiedProject.qaPassed, true);
    assert.equal(verifiedProject.securityPassed, true);
    assert.match(verifiedProject.testSummary ?? '', /node --test/);

    // Allow queued git PR commits & async peer dialogues to settle cleanly
    let finalPrj = verifiedProject;
    for (let w = 0; w < 25; w++) {
      if (
        finalPrj.gitRepo?.initialized &&
        (finalPrj.gitRepo?.pullRequests.length ?? 0) >= 1 &&
        srv.simulation
          .getMessagesPage({ limit: 100 })
          .messages.some((m) => m.fromAgentId !== 'ceo' && m.toAgentId !== 'all')
      ) {
        break;
      }
      await new Promise((r) => setTimeout(r, 200));
      finalPrj =
        (srv.simulation.getSnapshot().projects.find((p) => p.slug === slug) as typeof verifiedProject) ??
        finalPrj;
    }

    assert.equal(finalPrj.gitRepo?.defaultBranch, 'main');
    assert.equal(finalPrj.gitRepo?.initialized, true);
    assert.ok((finalPrj.gitRepo?.pullRequests.length ?? 0) >= 1);

    // Verify real Git commit diff endpoint works for PR inspection
    const firstPrRef =
      finalPrj.gitRepo?.pullRequests[0]?.branch || finalPrj.gitRepo?.latestCommitSha || 'HEAD';
    const prDiffRes = await fetch(
      `${baseUrl}/api/projects/${encodeURIComponent(slug)}/prs/${encodeURIComponent(firstPrRef)}`
    );
    assert.equal(prDiffRes.status, 200);
    const prDiffJson = (await prDiffRes.json()) as { diff: string };
    assert.ok(prDiffJson.diff.length > 10);

    // Verify two-way peer agent messages took place during pipeline execution
    const snapMessages = srv.simulation.getMessagesPage({ limit: 100 }).messages;
    assert.ok(snapMessages.some((m) => m.fromAgentId !== 'ceo' && m.toAgentId !== 'all'));

    const fileNames = verifiedProject.files.map((f) => f.filename);
    assert.ok((finalPrj as { buildLogs?: string[] }).buildLogs?.length);
    for (const expected of [
      '.github/workflows/ci.yml',
      'package.json',
      'schema.sql',
      'src/domain.mjs',
      'src/server.mjs',
      'tests/app.test.mjs',
      'index.html',
      'styles.css',
      'app.js',
      '05-qa-report.md',
      '06-security-audit.md',
    ]) {
      assert.ok(fileNames.includes(expected), `Expected ${expected} in project files`);
    }

    // Verify nested file inspection endpoint & entity-aware backend/schema/tests
    const nestedFileRes = await fetch(`${baseUrl}/api/projects/${slug}/files/src/server.mjs`);
    assert.equal(nestedFileRes.status, 200);
    const nestedJson = (await nestedFileRes.json()) as { content: string };
    assert.match(nestedJson.content, /createProductServer/);
    assert.match(nestedJson.content, /"key":"appointments"/);

    const schemaJson = (await (
      await fetch(`${baseUrl}/api/projects/${slug}/files/schema.sql`)
    ).json()) as { content: string };
    assert.match(schemaJson.content, /CREATE TABLE IF NOT EXISTS appointments/);
    assert.match(schemaJson.content, /patient TEXT NOT NULL/);
    assert.match(schemaJson.content, /schedule TEXT NOT NULL/);

    const initSqlJson = (await (
      await fetch(`${baseUrl}/api/projects/${slug}/files/db/init.sql`)
    ).json()) as { content: string };
    assert.match(initSqlJson.content, /CREATE TABLE IF NOT EXISTS appointments/);
    assert.match(initSqlJson.content, /INSERT INTO appointments \(patient, schedule, status\)/);

    const domainJson = (await (
      await fetch(`${baseUrl}/api/projects/${slug}/files/src/domain.mjs`)
    ).json()) as { content: string };
    assert.match(domainJson.content, /"key": "appointments"/);

    // Verify generated HTML reflects the dynamic directive title & entity-bound form/labels
    const htmlRes = await fetch(`${baseUrl}${previewUrl}`);
    assert.equal(htmlRes.status, 200);
    const htmlText = await htmlRes.text();
    assert.match(htmlText, /Klinik Gigi Modern Portal/);
    assert.match(htmlText, /Patient Name/);
    assert.match(htmlText, /Schedule/);
    assert.match(htmlText, /id="field-patient"/);
    assert.match(htmlText, /id="field-schedule"/);

    // Verify Revision / Continue Development endpoint updates files, merges PR, and re-verifies
    const reviseRes = await fetch(`${baseUrl}/api/projects/${slug}/revise`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        instructions: 'Tambahkan banner jam operasional klinik 08:00 - 20:00 WIB',
        filename: 'index.html',
      }),
    });
    assert.equal(reviseRes.status, 200);
    const revisedBody = (await reviseRes.json()) as {
      ok: boolean;
      project: {
        buildPassed: boolean;
        qaPassed: boolean;
        securityPassed: boolean;
        gitRepo?: { pullRequests: Array<{ branch: string }> };
      };
    };
    assert.equal(revisedBody.ok, true);
    assert.equal(revisedBody.project.buildPassed, true);
    assert.equal(revisedBody.project.qaPassed, true);
    assert.equal(revisedBody.project.securityPassed, true);
    assert.ok(
      revisedBody.project.gitRepo?.pullRequests.some((pr) =>
        pr.branch.startsWith('rev/')
      )
    );
    const revisedHtml = await (await fetch(`${baseUrl}${previewUrl}`)).text();
    assert.match(revisedHtml, /jam operasional klinik 08:00 - 20:00 WIB/);

    // Verify SQLite CRM lead submission & retrieval API
    const leadRes = await fetch(`${baseUrl}/api/projects/${slug}/leads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'pasien@klinik.id' }),
    });
    assert.equal(leadRes.status, 201);
    const leadData = (await leadRes.json()) as {
      ok: boolean;
      leadsCaptured: number;
      lead: { email: string };
    };
    assert.equal(leadData.ok, true);
    assert.equal(leadData.leadsCaptured, 1);
    assert.equal(leadData.lead.email, 'pasien@klinik.id');

    const listLeadsRes = await fetch(`${baseUrl}/api/projects/${slug}/leads`);
    assert.equal(listLeadsRes.status, 200);
    const listLeads = (await listLeadsRes.json()) as {
      leads: Array<{ email: string }>;
    };
    assert.equal(listLeads.leads.length, 1);
    assert.equal(listLeads.leads[0].email, 'pasien@klinik.id');

    // Verify ZIP archive export
    const zipRes = await fetch(`${baseUrl}/api/projects/${slug}/export.zip`);
    assert.equal(zipRes.status, 200);
    assert.equal(zipRes.headers.get('content-type'), 'application/zip');
    const zipBuf = Buffer.from(await zipRes.arrayBuffer());
    assert.equal(zipBuf.subarray(0, 4).toString('binary'), 'PK\x03\x04');

    // Verify POS Cashier directive builds an interactive POS web app (NOT a SaaS landing page)
    const posRes = await fetch(`${baseUrl}/api/directives`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Aplikasi Kasir POS Kedai Kopi',
        description: 'Kasir toko dengan keranjang belanja dan cetak struk.',
        priority: 'high',
        budgetUsd: 7000,
        createRealOutput: true,
      }),
    });
    assert.equal(posRes.status, 201);
    const posData = (await posRes.json()) as {
      project: { slug: string; previewUrl: string };
    };
    const posVerify = await fetch(
      `${baseUrl}/api/projects/${posData.project.slug}/verify`,
      { method: 'POST' }
    );
    assert.equal(posVerify.status, 200);
    const posVerifiedJson = (await posVerify.json()) as {
      buildPassed: boolean;
      qaPassed: boolean;
    };
    assert.equal(posVerifiedJson.buildPassed, true);
    assert.equal(posVerifiedJson.qaPassed, true);

    const posHtmlRes = await fetch(`${baseUrl}${posData.project.previewUrl}`);
    const posHtml = await posHtmlRes.text();
    assert.match(posHtml, /Keranjang & Pembayaran/);
    assert.match(posHtml, /Daftar Products/);
    assert.match(posHtml, /Product Name/);
    assert.match(posHtml, /id="field-price"/);
    assert.ok(!posHtml.includes('Interactive Team Savings Calculator'));

    // Verify Chatbot MVP directive builds a Python 3.12 container & passes python unittest
    const chatRes = await fetch(`${baseUrl}/api/directives`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Buatkan Chatbot MVP',
        description: 'Asisten chat interaktif berbasis Python dengan API /api/chat.',
        priority: 'high',
        budgetUsd: 6500,
        createRealOutput: true,
      }),
    });
    assert.equal(chatRes.status, 201);
    const chatData = (await chatRes.json()) as {
      project: { slug: string; previewUrl: string; techStack: string };
    };
    assert.equal(chatData.project.techStack, 'python');

    const chatVerify = await fetch(
      `${baseUrl}/api/projects/${chatData.project.slug}/verify`,
      { method: 'POST' }
    );
    assert.equal(chatVerify.status, 200);
    const chatVerified = (await chatVerify.json()) as {
      techStack: string;
      buildPassed: boolean;
      qaPassed: boolean;
      securityPassed: boolean;
      testSummary: string;
      files: Array<{ filename: string }>;
    };
    assert.equal(chatVerified.techStack, 'python');
    assert.equal(chatVerified.buildPassed, true);
    assert.equal(chatVerified.qaPassed, true);
    assert.equal(chatVerified.securityPassed, true);
    assert.match(chatVerified.testSummary, /python unittest/);
    assert.ok(chatVerified.files.some((f) => f.filename === 'src/server.py'));
    assert.ok(chatVerified.files.some((f) => f.filename === 'tests/test_app.py'));

    const chatHtml = await (await fetch(`${baseUrl}${chatData.project.previewUrl}`)).text();
    assert.match(chatHtml, /PYTHON CHATBOT MVP/);

    // Verify Herbal Store Landing Page builds domain-matched landing UI (not POS/SaaS) and revises cleanly
    const herbalRes = await fetch(`${baseUrl}/api/directives`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Landing Page Unik Toko Obat Herbal',
        description:
          'Buatkan landing page unik untuk toko obat herbal dan jamu alami bersertifikat BPOM.',
        priority: 'high',
        budgetUsd: 5500,
        createRealOutput: true,
        language: 'id',
      }),
    });
    assert.equal(herbalRes.status, 201);
    const herbalData = (await herbalRes.json()) as {
      project: { slug: string; previewUrl: string };
    };

    const herbalVerify = await fetch(
      `${baseUrl}/api/projects/${herbalData.project.slug}/verify`,
      { method: 'POST' }
    );
    assert.equal(herbalVerify.status, 200);
    const herbalVerified = (await herbalVerify.json()) as {
      buildPassed: boolean;
      qaPassed: boolean;
      securityPassed: boolean;
    };
    assert.equal(herbalVerified.buildPassed, true);
    assert.equal(herbalVerified.qaPassed, true);
    assert.equal(herbalVerified.securityPassed, true);

    const herbalHtml = await (await fetch(`${baseUrl}${herbalData.project.previewUrl}`)).text();
    assert.match(herbalHtml, /herbal|jamu|bpom|botanical/i);
    assert.ok(!herbalHtml.includes('Interactive Team Savings Calculator'));
    assert.ok(!herbalHtml.includes('Keranjang & Pembayaran'));

    const herbalRevise = await fetch(
      `${baseUrl}/api/projects/${herbalData.project.slug}/revise`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          instructions: 'Tambahkan promo paket imunitas diskon 20% dan badge Halal BPOM',
          filename: 'index.html',
        }),
      }
    );
    assert.equal(herbalRevise.status, 200);
    const herbalRevised = (await herbalRevise.json()) as {
      ok: boolean;
      project: {
        buildPassed: boolean;
        qaPassed: boolean;
        securityPassed: boolean;
        gitRepo?: { pullRequests: Array<{ branch: string; status: string }> };
      };
    };
    assert.equal(herbalRevised.ok, true);
    assert.equal(herbalRevised.project.buildPassed, true);
    assert.equal(herbalRevised.project.qaPassed, true);
    assert.equal(herbalRevised.project.securityPassed, true);
    assert.ok(
      herbalRevised.project.gitRepo?.pullRequests.some(
        (pr) => pr.branch.startsWith('rev/') && pr.status === 'merged'
      )
    );
  } finally {
    await srv.close();
    rmSync(tmpWorkspace, { recursive: true, force: true });
  }
});

test('All 7 production-ready offline scaffolds build, pass tests, and pass security scan', async () => {
  const tmpWorkspace = mkdtempSync(join(tmpdir(), 'avc-7scaffolds-'));
  const workspace = new RealProjectWorkspace(tmpWorkspace);
  const verifier = new ProjectSandboxVerifier();

  const cases = [
    { slug: 'demo-lawyer', title: 'Landing Page Personal Branding Lawyer', desc: 'Konsultasi hukum dan advokat korporasi', badge: /ADVOKAT &amp; KONSULTAN HUKUM/ },
    { slug: 'demo-berita', title: 'Luncurkan Portal Berita Nasional', desc: 'Portal berita dan redaksi digital', badge: /PORTAL BERITA REALTIME/ },
    { slug: 'demo-billing', title: 'Portal Billing Enterprise v2', desc: 'Sistem faktur invoice dan pembayaran SaaS', badge: /ENTERPRISE BILLING/ },
    { slug: 'demo-fraud', title: 'Real-Time Fraud Guard Monitor', desc: 'Keamanan transaksi dan audit kepatuhan', badge: /FRAUD GUARD &amp; COMPLIANCE/ },
    { slug: 'demo-chatbot', title: 'Asisten Chatbot MVP', desc: 'Bot tanya jawab pelanggan otomatis', badge: /PYTHON CHATBOT MVP/ },
    { slug: 'demo-pos', title: 'Aplikasi POS Kasir Cafe', desc: 'Kasir toko kopi dan cetak struk', badge: /POS KASIR INTERAKTIF/ },
    { slug: 'demo-kanban', title: 'Klinik Booking & Kanban Portal', desc: 'Manajemen antrean dan tugas tim', badge: /INTERACTIVE WORKSPACE/ },
  ];

  try {
    for (const c of cases) {
      const scaffold = workspace.generateDomainAppScaffold(c.slug, c.title, c.desc);
      assert.ok(scaffold, `Expected scaffold for ${c.slug}`);
      assert.match(scaffold.indexHtml, c.badge);

      const project = {
        id: c.slug,
        directiveId: 'dir-test',
        slug: c.slug,
        title: c.title,
        template: 'fullstack_app' as const,
        techStack: scaffold.techStack,
        stage: 'building' as const,
        previewUrl: `/preview/${c.slug}/index.html`,
        files: [],
        leadsCaptured: 0,
        buildPassed: false,
        qaPassed: false,
        securityPassed: false,
        testSummary: null,
        deployedAt: null,
      };

      workspace.writeProjectFile(project, 'styles.css', workspace.generateDesignSystemCss(), 'uiux', 'CSS');
      workspace.writeProjectFile(project, 'index.html', scaffold.indexHtml, 'frontend', 'HTML');
      workspace.writeProjectFile(project, 'app.js', scaffold.appJs, 'fullstack', 'JS');

      if (scaffold.extraFiles) {
        for (const [rel, content] of Object.entries(scaffold.extraFiles)) {
          workspace.writeProjectFile(project, rel, content, 'backend', 'Extra');
        }
      } else {
        workspace.writeProjectFile(project, 'package.json', workspace.generatePackageJson(c.slug, c.title), 'architect', 'Pkg');
        workspace.writeProjectFile(project, 'src/domain.mjs', workspace.generateBackendDomainMjs(c.title), 'backend', 'Domain');
        workspace.writeProjectFile(project, 'src/server.mjs', workspace.generateBackendServerMjs(), 'backend', 'Server');
        workspace.writeProjectFile(project, 'tests/app.test.mjs', workspace.generateProductTestMjs(), 'qa', 'Test');
      }

      const res = await verifier.verifyProjectDirectory(workspace.getProjectDir(c.slug), c.slug);
      assert.equal(res.buildPassed, true, `${c.slug} buildPassed failed`);
      assert.equal(res.qaPassed, true, `${c.slug} qaPassed failed: ${res.testSummary}`);
      assert.equal(res.securityPassed, true, `${c.slug} securityPassed failed`);
    }
  } finally {
    rmSync(tmpWorkspace, { recursive: true, force: true });
  }
});
