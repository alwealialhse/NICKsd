import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { extname, relative, resolve } from 'node:path';
import { corsHeaders as supabaseSdkCorsHeaders } from '@supabase/supabase-js/cors';

const root = resolve('.');
const runtimeFiles = [
  'script.js', 'admin.js', 'social-data.js', 'media-storage.js'
];
const checkedExtensions = new Set(['.css', '.html', '.js', '.json', '.md', '.mjs', '.sql', '.toml', '.txt', '.yml', '.yaml']);
const checkedFileNames = new Set(['.env.example', '.gitignore', '.nvmrc']);

function projectTextFiles(directory = root) {
  const ignoredDirectories = new Set(['.git', '.vercel', 'dist', 'node_modules']);
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) return ignoredDirectories.has(entry.name) ? [] : projectTextFiles(path);
    return checkedExtensions.has(extname(entry.name).toLowerCase()) || checkedFileNames.has(entry.name) ? [path] : [];
  });
}

test('the project tree contains no references to removed backend platforms', () => {
  const removedBackendNames = [
    String.fromCharCode(102, 105, 114, 101, 98, 97, 115, 101),
    String.fromCharCode(102, 105, 114, 101, 115, 116, 111, 114, 101),
    String.fromCharCode(102, 99, 109)
  ];
  const removedBackendPattern = new RegExp(removedBackendNames.join('|'), 'i');
  const matches = projectTextFiles()
    .filter(path => removedBackendPattern.test(readFileSync(path, 'utf8')));
  assert.deepEqual(matches.map(path => relative(root, path)), []);
});

test('Node version is pinned and Netlify SPA routing remains intact', () => {
  const manifest = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
  const nodeVersion = readFileSync(resolve(root, '.nvmrc'), 'utf8').trim();
  const netlify = readFileSync(resolve(root, 'netlify.toml'), 'utf8');
  const vercel = JSON.parse(readFileSync(resolve(root, 'vercel.json'), 'utf8'));
  assert.equal(nodeVersion, '24.12.0');
  assert.equal(manifest.engines?.node, '>=24.12.0');
  assert.match(netlify, /NODE_VERSION\s*=\s*"24\.12\.0"/);
  assert.match(netlify, /from\s*=\s*"\/\*"/);
  assert.match(netlify, /to\s*=\s*"\/index\.html"/);
  for (const kind of ['profile', 'post', 'group']) {
    assert.ok(vercel.rewrites.some(rule => rule.source.startsWith(`/${kind}/`) && rule.destination === '/index.html'));
  }
});

test('every browser data module uses the Supabase client adapter', () => {
  const manifest = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
  assert.deepEqual(Object.keys(manifest.dependencies), ['@supabase/supabase-js']);
  assert.ok(manifest.devDependencies.vite);
  assert.equal(existsSync(resolve(root, 'supabase-client.js')), true);
  assert.match(readFileSync(resolve(root, 'supabase-client.js'), 'utf8'), /from\s+['"]@supabase\/supabase-js['"]/);
  for (const file of runtimeFiles) {
    const source = readFileSync(resolve(root, file), 'utf8');
    assert.match(source, /from\s+['"]\.\/supabase-client\.js['"]/i, `${file} must use the shared Supabase adapter`);
  }
});

test('every browser app API action has a matching local Supabase Edge Function handler', () => {
  const files = [...runtimeFiles, 'supabase-client.js'];
  const browserActions = new Set(files.flatMap(file => {
    const source = readFileSync(resolve(root, file), 'utf8');
    return [...source.matchAll(/callAppApi\(\s*['\"]([^'\"]+)['\"]/g)].map(match => match[1]);
  }));
  const edge = readFileSync(resolve(root, 'supabase/functions/app-api/index.ts'), 'utf8');
  const edgeActions = new Set([...edge.matchAll(/action\s*===\s*['\"]([^'\"]+)['\"]/g)].map(match => match[1]));
  assert.deepEqual([...browserActions].sort(), [...edgeActions].sort());
});

test('Vercel browser requests use a same-origin API proxy while the server still forwards the user session', () => {
  const client = readFileSync(resolve(root, 'supabase-client.js'), 'utf8');
  const proxy = readFileSync(resolve(root, 'api/app-api.js'), 'utf8');
  assert.match(client, /hostname\.endsWith\('\.vercel\.app'\)/);
  assert.match(client, /fetch\('\/api\/app-api'/);
  assert.match(client, /supabase\.auth\.getSession\(\)/);
  assert.match(proxy, /authorization,\s*'Bearer|authorization\s*,/i);
  assert.match(proxy, /authorization,\s*\n\s*'content-type'/i);
  assert.doesNotMatch(proxy, /SUPABASE_SERVICE_ROLE_KEY|service_role/i);
});

test('the admin panel is code-split and only loaded when requested', () => {
  const app = readFileSync(resolve(root, 'script.js'), 'utf8');
  assert.match(app, /import\(['"]\.\/admin\.js['"]\)/);
  assert.doesNotMatch(app, /import\s*\{\s*adminPageMarkup\s*,\s*mountAdminPanel\s*\}\s*from\s*['"]\.\/admin\.js['"]/);
});

test('Supabase local configuration has no hard-coded remote project target', () => {
  const client = readFileSync(resolve(root, 'supabase-client.js'), 'utf8');
  const exampleEnv = readFileSync(resolve(root, '.env.example'), 'utf8');
  const config = readFileSync(resolve(root, 'supabase/config.toml'), 'utf8');
  assert.match(client, /VITE_SUPABASE_URL\s*\|\|\s*''/);
  assert.match(client, /SUPABASE_URL\s*\|\|\s*'https:\/\/unconfigured\.invalid'/);
  assert.doesNotMatch(`${client}\n${exampleEnv}\n${config}`, /dvzgzmejudpxqvlpmvpn/);
  assert.match(exampleEnv, /^VITE_SUPABASE_URL=\s*$/m);
  assert.match(exampleEnv, /^VITE_SUPABASE_PUBLISHABLE_KEY=\s*$/m);
  assert.match(config, /project_id\s*=\s*"anmessa-local"/);
  assert.doesNotMatch(config, /fxnrqewjyaxjdhusekjf/);
});

test('Supabase Auth supports email registration, password sign-in, recovery, and Google OAuth', () => {
  const client = readFileSync(resolve(root, 'supabase-client.js'), 'utf8');
  const authActions = readFileSync(resolve(root, 'supabase-auth.js'), 'utf8');
  const app = readFileSync(resolve(root, 'script.js'), 'utf8');
  const edge = readFileSync(resolve(root, 'supabase/functions/app-api/index.ts'), 'utf8');
  assert.match(authActions, /client\.auth\.signUp\(/);
  assert.match(authActions, /client\.auth\.signInWithPassword\(/);
  assert.match(authActions, /client\.auth\.resetPasswordForEmail\(/);
  assert.match(authActions, /client\.auth\.updateUser\(\{ password:/);
  assert.match(authActions, /provider: 'google'/);
  assert.match(client, /createSupabaseAuthActions\(/);
  assert.match(app, /data-auth-form="sign-up"/);
  assert.match(app, /data-auth-form="forgot-password"/);
  assert.match(edge, /p_email_verified: Boolean\(user\.email_confirmed_at\)/);
  assert.doesNotMatch(edge, /تسجيل الدخول متاح عبر حساب Google فقط/);
});

test('More shows administration to authorized roles and offers the verified owner a server-checked setup path', () => {
  const app = readFileSync(resolve(root, 'script.js'), 'utf8');
  assert.match(app, /const showAdminEntry = canAccessAdminPanel\(\) \|\| canRequestOwnerAdminAccess\(\)/);
  assert.match(app, /header\(showAdminEntry \? 'الإدارة' : 'التصنيفات'\)/);
  assert.match(app, /showAdminEntry\s*\?\s*`<button type="button" class="classification-card admin-classification-card" data-action="open-admin"/);
  assert.match(app, /data-title="أعلى المساهمين"/);
  assert.match(app, /function canAccessAdminPanel\(\) \{\s*if \(!state\.authUser \|\| !state\.roleReady\) return false;/);
  assert.match(app, /function canRequestOwnerAdminAccess\(\) \{\s*return Boolean\(state\.authUser[\s\S]*?state\.authUser\.emailVerified === true\)/);
  assert.match(app, /case 'open-admin':\s*if \(canAccessAdminPanel\(\)\) openAdminPanelPage\(\);\s*else if \(canRequestOwnerAdminAccess\(\)\) void requestOwnerAdminAccess\(\)/);
  assert.match(app, /const claim = await callAppApi\('claimProjectOwner'\)/);
});

test('Edge Function transport failures are localized without hiding server authorization errors', () => {
  const client = readFileSync(resolve(root, 'supabase-client.js'), 'utf8');
  assert.match(client, /error\.name === 'FunctionsFetchError'/);
  assert.match(client, /supabase\/function-unreachable/);
  assert.match(client, /تعذر الاتصال بخدمة Supabase/);
  assert.match(client, /String\(details\.message \|\| error\.message/);
});

test('app-api answers preflight with the complete Supabase SDK header set, then authenticates each POST', () => {
  const api = readFileSync(resolve(root, 'supabase/functions/app-api/index.ts'), 'utf8');
  const config = readFileSync(resolve(root, 'supabase/config.toml'), 'utf8');
  const sdkHeaders = new Set(supabaseSdkCorsHeaders['Access-Control-Allow-Headers'].split(',').map(header => header.trim().toLowerCase()));
  assert.match(api, /import \{ corsHeaders as supabaseSdkCorsHeaders \} from 'npm:@supabase\/supabase-js@2\/cors'/);
  assert.match(api, /supabaseSdkCorsHeaders\['Access-Control-Allow-Headers'\]/);
  assert.match(api, /'x-region'/);
  assert.match(api, /parsed\.hostname\.endsWith\('\.vercel\.app'\)/);
  for (const header of ['authorization', 'x-client-info', 'apikey', 'content-type', 'x-retry-count', 'traceparent', 'tracestate', 'baggage']) {
    assert.ok(sdkHeaders.has(header), `Supabase SDK CORS must allow ${header}`);
  }
  assert.match(api, /if \(request\.method === 'OPTIONS'\) return new Response\('ok', \{ headers \}\)/);
  assert.match(api, /const user = await getUser\(request\);\s*if \(!user\) fail\('unauthenticated', 'تسجيل الدخول مطلوب\.', 401\);/);
  assert.match(api, /admin\.auth\.getUser\(token\)/);
  assert.match(config, /\[functions\.app-api\][\s\S]*?verify_jwt = false/);
});
