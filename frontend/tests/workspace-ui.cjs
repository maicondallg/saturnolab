// Run after npm run build. Use a private workspace and user config for the test.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

async function main() {
  const root = path.resolve(__dirname, '../..');
  const python = process.env.PYTHON || path.join(root, '.venv',
    process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'saturnolab-ui-'));
  const workspace = path.join(home, 'workspace');
  fs.mkdirSync(workspace);
  const html = '<iframe sandbox="allow-same-origin" style="height:280px" srcdoc="' +
    '&lt;button onclick=&quot;this.textContent=1&quot;&gt;0&lt;/button&gt;' +
    '&lt;script&gt;document.title = &quot;ready&quot;&lt;/script&gt;"></iframe>';
  fs.writeFileSync(path.join(workspace, 'Test.ipynb'), JSON.stringify({
    nbformat: 4, nbformat_minor: 5, metadata: {},
    cells: [{
      id: 'demo', cell_type: 'code', execution_count: 1, metadata: {},
      source: 'from IPython.display import HTML\nHTML(' + JSON.stringify(html) + ')',
      outputs: [{ output_type: 'display_data', metadata: {}, data: { 'text/html': [html] } }],
    }],
  }));
  const server = spawn(python, ['-m', 'uvicorn', 'saturnolab.main:app', '--port', '0'], {
    cwd: root, env: { ...process.env, HOME: home, USERPROFILE: home, SATURNOLAB_WORKSPACE: workspace },
  });
  try {
    const url = await new Promise((resolve, reject) => {
      server.once('error', reject);
      let log = '';
      server.stderr.on('data', chunk => {
        log += chunk;
        const match = log.match(/http:\/\/127\.0\.0\.1:\d+/);
        if (match) resolve(match[0]);
      });
      server.once('exit', () => reject(new Error(log)));
    });
    const page = await browser.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(url);
    await page.getByText('Configurações', { exact: true }).last().click();
    await page.getByText('Inteligência Artificial', { exact: true }).first().click();
    await page.getByRole('button', { name: 'Antigravity', exact: true }).click();
    assert.equal(await page.locator('input[type=password]').count(), 0);
    await page.getByPlaceholder('Padrão do Antigravity').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('.saturno-file-row').filter({ hasText: 'Test.ipynb' }).click();
    const frame = page.locator('iframe');
    const button = frame.contentFrame().getByRole('button');
    await button.click();
    assert.equal(await button.textContent(), '1');
    assert.equal(await frame.getAttribute('sandbox'), 'allow-scripts allow-downloads');
    assert.equal(await frame.evaluate(el => el.contentDocument), null);
    assert.equal(await frame.evaluate(el => el.offsetHeight), 280);
    await page.getByRole('button', { name: 'Ambiente Python' }).click();
    await page.locator('aside').getByText(/Python 3\./).waitFor();
    await page.getByLabel('Buscar pacotes').fill('IPYKERNEL');
    await page.locator('aside li').filter({ hasText: 'ipykernel' }).waitFor();
    await page.locator('.cm-content').first().click();
    await page.keyboard.press('Control+Enter');
    await frame.contentFrame().getByText('0', { exact: true }).waitFor();
    assert.equal(await button.evaluate(el => el.ownerDocument.title), 'ready');
    console.log('Passed: Antigravity settings, environment search, saved and live iframe outputs.');
  } finally {
    await browser.close();
    if (server.pid && server.exitCode === null) {
      server.kill();
      await once(server, 'exit');
    }
    fs.rmSync(home, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
