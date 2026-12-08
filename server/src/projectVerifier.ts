import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface VerificationResult {
  buildPassed: boolean;
  qaPassed: boolean;
  securityPassed: boolean;
  testSummary: string;
  reviewReport: string;
  qaReport: string;
  securityReport: string;
}

export class ProjectSandboxVerifier {
  public async verifyProjectDirectory(
    projectDir: string,
    slug: string
  ): Promise<VerificationResult> {
    const files = this.collectFiles(projectDir);
    const jsFiles = files.filter(
      (f) => f.endsWith('.js') || f.endsWith('.mjs')
    );

    // 1. Real Node syntax check (`node --check`) on every generated JS/MJS module
    const syntaxResults: Array<{ file: string; ok: boolean; err?: string }> = [];
    for (const relPath of jsFiles) {
      try {
        await execFileAsync(process.execPath, ['--check', join(projectDir, relPath)], {
          timeout: 5000,
        });
        syntaxResults.push({ file: relPath, ok: true });
      } catch (err) {
        syntaxResults.push({
          file: relPath,
          ok: false,
          err: err instanceof Error ? err.message : 'Syntax error',
        });
      }
    }
    const buildPassed =
      syntaxResults.length > 0 && syntaxResults.every((r) => r.ok);

    // 2. Real automated test execution (`node --test`) against generated project tests
    const testFiles = files.filter((f) => f.endsWith('.test.mjs'));
    let testPassed = false;
    let testSummary = 'No test files found';
    let testStdout = '';

    if (testFiles.length > 0 && buildPassed) {
      try {
        const { stdout, stderr } = await execFileAsync(
          process.execPath,
          ['--test', ...testFiles.map((tf) => join(projectDir, tf))],
          {
            cwd: projectDir,
            timeout: 12000,
          }
        );
        testStdout = (stdout || stderr || '').trim();
        testPassed = true;
        const passMatch = testStdout.match(/pass\s+(\d+)/i);
        const failMatch = testStdout.match(/fail\s+(\d+)/i);
        const pCount = passMatch?.[1] ?? '1+';
        const fCount = failMatch?.[1] ?? '0';
        testSummary = `${pCount} passed, ${fCount} failed (node --test)`;
      } catch (err) {
        testPassed = false;
        const msg = err instanceof Error ? err.message : String(err);
        testStdout = msg.slice(0, 500);
        testSummary = 'node --test failed';
      }
    }

    // 3. Static HTML/CSS/DOM checks (app-agnostic for any web product or landing page)
    const html = this.safeRead(join(projectDir, 'index.html'));
    const css = this.safeRead(join(projectDir, 'styles.css'));
    const js = this.safeRead(join(projectDir, 'app.js'));
    const hasViewport = html.includes('name="viewport"');
    const hasTitle = html.includes('<title>') && html.includes('</title>');
    const hasInteractiveApp =
      js.includes('addEventListener') || js.includes('document.');
    const hasCss = css.length > 150;
    const qaPassed =
      buildPassed && testPassed && hasViewport && hasTitle && hasInteractiveApp && hasCss;

    // 4. Static Security Scan across all generated source files
    const findings: string[] = [];
    for (const relPath of files) {
      if (relPath.endsWith('.md') || relPath.endsWith('.json')) continue;
      const content = this.safeRead(join(projectDir, relPath));
      if (/\beval\s*\(/.test(content)) findings.push(`${relPath}: eval()`);
      if (/new\s+Function\b/.test(content)) findings.push(`${relPath}: new Function`);
      if (/\.innerHTML\s*=/.test(content)) findings.push(`${relPath}: innerHTML assignment`);
      if (/sk-(?:ant-)?[A-Za-z0-9]{16,}/.test(content)) {
        findings.push(`${relPath}: potential hardcoded API secret`);
      }
      if (/child_process/.test(content) && !relPath.endsWith('.test.mjs')) {
        findings.push(`${relPath}: child_process import`);
      }
    }
    const securityPassed = findings.length === 0;

    const reviewReport = `# Automated Code Review (${slug})
- **Files Inspected**: ${files.length} files (${jsFiles.length} JS/MJS modules)
- **Syntax Check (\`node --check\`)**:
${syntaxResults.map((r) => `  - \`${r.file}\`: **${r.ok ? 'PASS' : `FAIL (${r.err})`}**`).join('\n')}
- **Verdict**: **${buildPassed ? 'APPROVED' : 'NEEDS REVISION'}**
`;

    const qaReport = `# Real Automated QA & Test Verification (${slug})
- **Build / Syntax Gate**: **${buildPassed ? 'PASS' : 'FAIL'}**
- **Test Runner (\`node --test\`)**: **${testPassed ? 'PASS' : 'FAIL'}** (${testSummary})
- **HTML Viewport & Title Valid**: **${hasViewport && hasTitle ? 'PASS' : 'FAIL'}**
- **Interactive Client JS & Stylesheet**: **${hasInteractiveApp && hasCss ? 'PASS' : 'FAIL'}**

## Raw Test Output
\`\`\`
${testStdout || 'No output'}
\`\`\`
`;

    const securityReport = `# Security Static Analysis (${slug})
- **Files Scanned**: ${files.filter((f) => !f.endsWith('.md') && !f.endsWith('.json')).length}
- **Dangerous Pattern Scan**: **${securityPassed ? 'CLEAN (0 findings)' : `${findings.length} flagged`}**
${findings.map((f) => `- Flagged: \`${f}\``).join('\n')}
- **Clearance**: **${securityPassed ? 'CLEARED FOR DEPLOY' : 'BLOCKED'}**
`;

    return {
      buildPassed,
      qaPassed,
      securityPassed,
      testSummary,
      reviewReport,
      qaReport,
      securityReport,
    };
  }

  private collectFiles(dir: string, prefix = ''): string[] {
    if (!existsSync(dir)) return [];
    const out: string[] = [];
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      const rel = prefix ? `${prefix}/${entry}` : entry;
      const st = statSync(full);
      if (st.isDirectory()) {
        out.push(...this.collectFiles(full, rel));
      } else {
        out.push(rel);
      }
    }
    return out;
  }

  private safeRead(path: string): string {
    return existsSync(path) ? readFileSync(path, 'utf-8') : '';
  }
}
