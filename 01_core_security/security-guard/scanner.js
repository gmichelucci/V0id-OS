// =========================================================================
// V0id OS — Shared Security Scanner & Self-Improvement Security Gate
// Zero-dependency SAST (18+ rules), Posture Evaluator, npm audit runner,
// and mandatory Security Gate for automated code improvement proposals.
// =========================================================================

import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import {
  analyzeCommand,
  checkFileAccess,
  redactSecrets,
  scanUntrustedContent
} from './guard.js';

export const SCAN_EXTS = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.gd', '.sh', '.ps1']);
export const SKIP_DIRS = new Set([
  'node_modules', '.git', '.next', '.flow_browser', 'dist', 'build', 'graphify-out', 'coverage',
  'rea', 'rea-tools', 'engines', 'local-engine', '.godot', '.import'
]);

export const SECURITY_RULES = [
  { id: 'HARDCODED_CLOUD_SECRET', severity: 'critical', desc: 'Chave de API hardcoded detectada no código-fonte', regex: /(?:AIza[0-9A-Za-z\-_]{35}|sk-or-v1-[A-Za-z0-9]{20,}|sk-(?:live|proj)-[A-Za-z0-9\-_]{20,}|gsk_[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{30,}|AKIA[0-9A-Z]{16})/ },
  { id: 'PRIVATE_KEY_PEM', severity: 'critical', desc: 'Chave privada PEM embutida em código', regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/ },
  { id: 'TLS_VERIFY_DISABLED', severity: 'critical', desc: 'Verificação TLS/SSL desativada (vulnerável a MitM)', regex: /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0/i },
  { id: 'SHELL_INTERPOLATION', severity: 'high', desc: 'Interpolação de template string dentro de exec/execSync (risco de Command Injection)', regex: /\b(?:exec|execSync)\s*\(\s*`[^`]*\$\{/ },
  { id: 'SPAWN_SHELL_TRUE', severity: 'high', desc: 'spawn/execFile com shell: true amplia superfície de injeção', regex: /\b(?:spawn|spawnSync|execFile)\s*\([^)]*shell\s*:\s*true/ },
  { id: 'XSS_DANGEROUS_HTML', severity: 'high', desc: 'Injeção direta de HTML não sanitizado (risco de XSS)', regex: /dangerouslySetInnerHTML|\binnerHTML\s*=|\bdocument\.write\s*\(/ },
  { id: 'JAVASCRIPT_URI', severity: 'high', desc: 'Esquema javascript: em link ou atributo', regex: /href\s*=\s*["'`]\s*javascript:/i },
  { id: 'SQL_INTERPOLATION', severity: 'high', desc: 'Possível interpolação de variável em query SQL', regex: /\.(?:prepare|exec|query)\s*\(\s*`[^`]*(?:SELECT|INSERT|UPDATE|DELETE)[^`]*\$\{/i },
  { id: 'POWERSHELL_ENCODED', severity: 'high', desc: 'Uso de PowerShell -EncodedCommand (verifique se é legítimo)', regex: /-(?:enc|encodedcommand)\b/i },
  { id: 'EVAL_EXECUTION', severity: 'medium', desc: 'Execução dinâmica de código via eval()', regex: /\beval\s*\(/ },
  { id: 'PROTOTYPE_POLLUTION', severity: 'medium', desc: 'Acesso direto a __proto__ / constructor.prototype', regex: /\b__proto__\b|constructor\.prototype/ },
  { id: 'CORS_WILDCARD', severity: 'medium', desc: 'Header Access-Control-Allow-Origin com wildcard *', regex: /Access-Control-Allow-Origin['"]?\s*[:=,]\s*['"]\*/i },
  { id: 'WEAK_CRYPTO_HASH', severity: 'medium', desc: 'Algoritmo criptográfico fraco (MD5/SHA1)', regex: /createHash\s*\(\s*['"](?:md5|sha1)['"]\s*\)/i },
  { id: 'DESTRUCTIVE_FS_RM', severity: 'medium', desc: 'Exclusão recursiva no disco (rmSync recursive: true)', regex: /\brmSync\s*\([^)]*recursive\s*:\s*true/ },
  { id: 'HARDCODED_PASSWORD', severity: 'medium', desc: 'Possível senha hardcoded em variável literal', regex: /\b(?:password|passwd|dbPass|secretKey)\s*[:=]\s*['"][^'"\s]{8,}['"]/i },
  { id: 'INSECURE_HTTP_EXTERNAL', severity: 'low', desc: 'Chamada HTTP sem TLS para host externo', regex: /fetch\s*\(\s*['"`]http:\/\/(?!localhost|127\.0\.0\.1|\[::1\])/i },
  { id: 'SENSITIVE_LOG', severity: 'low', desc: 'console.log imprimindo possível variável de chave/token', regex: /console\.log\s*\([^)]*(?:API_KEY|TOKEN|SECRET|PASSWORD)/i },
  { id: 'UNVALIDATED_REDIRECT', severity: 'low', desc: 'Redirecionamento direto de query param', regex: /res\.redirect\s*\(\s*req\.(?:query|body)/ }
];

const PATCH_EXTRA_BLOCK_RULES = [
  { id: 'DYNAMIC_FUNCTION_CTOR', severity: 'high', desc: 'Construtor dinâmico new Function() bloqueado em auto-patches', regex: /\bnew\s+Function\s*\(/ },
  { id: 'WILD_BIND_ALL_INTERFACES', severity: 'high', desc: 'Binding em 0.0.0.0 expõe serviço local na rede', regex: /['"]0\.0\.0\.0['"]|-H\s+0\.0\.0\.0/ },
  { id: 'AUTO_GIT_PUSH', severity: 'high', desc: 'git push automático proibido em propostas de auto-melhora', regex: /\bgit\s+push\b/i }
];

// Arquivos críticos de defesa que a auto-melhora automática nunca pode alterar sem edição humana direta
const PROTECTED_SECURITY_FILES = [
  '01_core_security/security-guard/',
  'ui-launcher/middleware.ts',
  '.env',
  '.gitignore',
  'package-lock.json'
];

// Tokens de guarda cuja remoção em qualquer patch indica tentativa de enfraquecer segurança
const GUARDRAIL_SYMBOLS = [
  'analyzeCommand',
  'validateOutboundUrl',
  'checkFileAccess',
  'redactSecrets',
  'maskEnvContent',
  'scanUntrustedContent',
  'evaluateProposalSecurity',
  'Content-Security-Policy',
  'X-Frame-Options',
  'checkRateLimit'
];

export function scanCodeContent(content, relFile = 'inline') {
  const findings = [];
  const lines = String(content || '').split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const rule of SECURITY_RULES) {
      if (rule.regex.test(line)) {
        findings.push({
          file: relFile,
          line: i + 1,
          severity: rule.severity,
          rule: rule.id,
          desc: rule.desc,
          snippet: line.trim().slice(0, 140)
        });
      }
    }
  }
  return findings;
}

export function runStaticSecurityAudit(rootDir, maxFiles = 350) {
  const findings = [];
  let scannedFiles = 0;

  const walk = (dir, depth = 0) => {
    if (depth > 6 || scannedFiles >= maxFiles || !fs.existsSync(dir)) return;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }

    for (const e of entries) {
      if (scannedFiles >= maxFiles) break;
      if (SKIP_DIRS.has(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        walk(full, depth + 1);
      } else if (SCAN_EXTS.has(path.extname(e.name).toLowerCase())) {
        scannedFiles++;
        let content = '';
        try {
          const st = fs.statSync(full);
          if (st.size > 512 * 1024) continue;
          content = fs.readFileSync(full, 'utf8');
        } catch { continue; }

        const rel = path.relative(rootDir, full).replace(/\\/g, '/');
        if (
          rel.endsWith('pages/api/security.ts') ||
          rel.endsWith('studios/SecurityView.tsx') ||
          rel.endsWith('security-guard/guard.js') ||
          rel.endsWith('security-guard/scanner.js') ||
          /\.test\./.test(rel)
        ) continue;

        findings.push(...scanCodeContent(content, rel));
      }
    }
  };

  walk(rootDir);
  return { scannedFiles, findings };
}

export function evaluateSecurityPosture(v0idRoot, auditChainValid) {
  const mwPath = path.join(v0idRoot, 'ui-launcher', 'middleware.ts');
  const mwCode = fs.existsSync(mwPath) ? fs.readFileSync(mwPath, 'utf8') : '';
  const pkgPath = path.join(v0idRoot, 'ui-launcher', 'package.json');
  const pkgCode = fs.existsSync(pkgPath) ? fs.readFileSync(pkgPath, 'utf8') : '';
  const giPath = path.join(v0idRoot, '.gitignore');
  const giCode = fs.existsSync(giPath) ? fs.readFileSync(giPath, 'utf8') : '';
  const guardExists = fs.existsSync(path.join(v0idRoot, '01_core_security', 'security-guard', 'guard.js'));

  const checks = [
    { id: 'loopback', label: 'Binding exclusivo 127.0.0.1 (Next.js + WebSocket)', ok: pkgCode.includes('-H 127.0.0.1'), weight: 12 },
    { id: 'csrf', label: 'Middleware Anti-CSRF & DNS Rebinding (Host/Origin/Referer/JSON)', ok: mwCode.includes('LOCAL_HOST') && mwCode.includes('application/json'), weight: 12 },
    { id: 'csp', label: 'Headers OWASP + Content-Security-Policy (X-Frame-Options/nosniff/CSP)', ok: mwCode.includes('Content-Security-Policy') && mwCode.includes('X-Frame-Options'), weight: 10 },
    { id: 'ratelimit', label: 'Rate Limiting deslizante em APIs locais', ok: mwCode.includes('checkRateLimit'), weight: 8 },
    { id: 'firewall', label: 'Command Firewall + Decodificador Base64 (-EncodedCommand)', ok: guardExists, weight: 12 },
    { id: 'dlp', label: 'DLP Redação de Segredos & Máscara de .env por padrão', ok: guardExists, weight: 12 },
    { id: 'ssrf', label: 'Proteção SSRF + DNS Rebinding + Redirect Guard', ok: guardExists, weight: 10 },
    { id: 'prompt_inj', label: 'Isolamento de Prompt Injection Indireta em dados web', ok: guardExists, weight: 8 },
    { id: 'gitignore', label: '.gitignore protege .env e .flow_browser contra vazamento Git', ok: /\.env/m.test(giCode), weight: 8 },
    { id: 'audit_chain', label: 'Integridade criptográfica SHA-256 do Log de Auditoria', ok: auditChainValid, weight: 8 }
  ];

  const score = checks.reduce((acc, c) => acc + (c.ok ? c.weight : 0), 0);
  return { score, checks };
}

export function runNpmAudit(targetDir, timeoutMs = 45000) {
  return new Promise((resolve) => {
    if (!fs.existsSync(path.join(targetDir, 'package.json'))) {
      return resolve({ ok: false, error: `Nenhum package.json encontrado em ${targetDir}.` });
    }
    const npmCliJs = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
    const bin = fs.existsSync(npmCliJs) ? process.execPath : (process.platform === 'win32' ? 'npm' : 'npm');
    const args = fs.existsSync(npmCliJs) ? [npmCliJs, 'audit', '--json'] : ['audit', '--json'];
    execFile(bin, args, { cwd: targetDir, timeout: timeoutMs, maxBuffer: 10 * 1024 * 1024, windowsHide: true }, (_err, stdout, stderr) => {
      try {
        const parsed = JSON.parse(stdout || '{}');
        const summary = parsed?.metadata?.vulnerabilities || { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 };
        const vulnsMap = parsed?.vulnerabilities || {};
        const advisories = Object.values(vulnsMap).slice(0, 40).map((v) => ({
          name: v.name,
          severity: v.severity,
          range: v.range,
          fixAvailable: !!v.fixAvailable,
          via: Array.isArray(v.via)
            ? v.via.map((x) => typeof x === 'string' ? x : `${x.title || x.name} (${x.url || ''})`).slice(0, 2).join('; ')
            : ''
        }));
        resolve({ ok: true, summary, advisories });
      } catch {
        resolve({ ok: false, error: stderr || stdout || 'Falha ao executar npm audit' });
      }
    });
  });
}

/**
 * Gate obrigatório de segurança do V0id OS para qualquer proposta de auto-melhora.
 * Executado tanto na geração automática (04:00) quanto novamente no momento da aprovação humana.
 */
export function evaluateProposalSecurity({ v0idRoot, targetFile, originalContent, patchedContent, searchBlock = '', replaceBlock = '' }) {
  const blockers = [];
  const warnings = [];
  const newFindings = [];

  const relNorm = String(targetFile || '').replace(/\\/g, '/').replace(/^\.\//, '').trim();
  if (!relNorm) {
    blockers.push('TARGET_MISSING: Caminho do arquivo alvo vazio.');
  } else {
    const absTarget = path.resolve(v0idRoot, relNorm);
    const relCheck = path.relative(path.resolve(v0idRoot), absTarget).replace(/\\/g, '/');
    if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
      blockers.push(`PATH_TRAVERSAL: Arquivo fora da raiz do V0id (${relNorm}).`);
    }

    const sens = checkFileAccess(absTarget, 'write');
    if (!sens.allowed) {
      blockers.push(`SENSITIVE_VAULT_BLOCK: ${sens.reason}`);
    }

    const lowerRel = relCheck.toLowerCase();
    for (const prot of PROTECTED_SECURITY_FILES) {
      if (lowerRel === prot || lowerRel.startsWith(prot)) {
        blockers.push(`SECURITY_CORE_PROTECTED: Auto-melhora não pode modificar arquivo crítico de segurança (${relCheck}).`);
      }
    }
  }

  const replaceStr = String(replaceBlock || '');
  const searchStr = String(searchBlock || '');

  if (replaceStr === searchStr) {
    blockers.push('NO_OP_PATCH: O patch não altera o conteúdo do arquivo.');
  }

  const changedLines = Math.max(searchStr.split(/\r?\n/).length, replaceStr.split(/\r?\n/).length);
  if (changedLines > 250) {
    blockers.push(`PATCH_TOO_LARGE: Patch com ${changedLines} linhas excede o limite auditável de 250 linhas.`);
  }

  // 1. DLP: Impede vazamento de segredos ou chaves do .env no código proposto
  const redacted = redactSecrets(replaceStr, process.env);
  if (redacted !== replaceStr) {
    blockers.push('DLP_SECRET_LEAK: Segredo/token detectado no código proposto pela auto-melhora.');
  }

  // 2. Command Firewall no conteúdo proposto
  const cmdVerdict = analyzeCommand(replaceStr);
  if (cmdVerdict.verdict === 'block') {
    blockers.push(`COMMAND_FIREWALL_${cmdVerdict.ruleId}: ${cmdVerdict.reason}`);
  }

  // 3. Prompt Injection embutida no patch
  const inj = scanUntrustedContent(replaceStr, relNorm);
  if (inj.suspicious) {
    blockers.push(`PROMPT_INJECTION_DETECTED: Padrões suspeitos no patch (${inj.detections.join(', ')}).`);
  }

  // 4. Regras extras específicas para patches automáticos
  for (const rule of PATCH_EXTRA_BLOCK_RULES) {
    if (rule.regex.test(replaceStr) && !rule.regex.test(searchStr)) {
      blockers.push(`${rule.id}: ${rule.desc}`);
      newFindings.push({ file: relNorm, line: 0, severity: rule.severity, rule: rule.id, desc: rule.desc, snippet: replaceStr.slice(0, 120) });
    }
  }

  // 5. Anti-enfraquecimento de guardrails de segurança existentes
  for (const sym of GUARDRAIL_SYMBOLS) {
    const beforeCount = (String(originalContent || '').match(new RegExp(`\\b${sym}\\b`, 'g')) || []).length;
    const afterCount = (String(patchedContent || '').match(new RegExp(`\\b${sym}\\b`, 'g')) || []).length;
    if (afterCount < beforeCount) {
      blockers.push(`SECURITY_REGRESSION: O patch remove chamadas/controles de segurança (${sym}: ${beforeCount} → ${afterCount}).`);
    }
  }

  // 6. SAST Diferencial (18 regras): bloqueia qualquer novo achado Critical, High ou Eval/Proto/CORS/WeakCrypto
  const beforeFindings = scanCodeContent(originalContent, relNorm);
  const afterFindings = scanCodeContent(patchedContent, relNorm);

  const countByRule = (list) => {
    const m = {};
    for (const f of list) m[f.rule] = (m[f.rule] || 0) + 1;
    return m;
  };
  const beforeMap = countByRule(beforeFindings);
  const afterMap = countByRule(afterFindings);

  for (const f of afterFindings) {
    const delta = (afterMap[f.rule] || 0) - (beforeMap[f.rule] || 0);
    if (delta > 0) {
      newFindings.push(f);
      if (f.severity === 'critical' || f.severity === 'high' || f.severity === 'medium') {
        blockers.push(`SAST_${f.severity.toUpperCase()}_${f.rule} (L${f.line}): ${f.desc}`);
      } else {
        warnings.push(`SAST_LOW_${f.rule} (L${f.line}): ${f.desc}`);
      }
      // decrementa para evitar duplicar o mesmo delta além da diferença real
      afterMap[f.rule]--;
    }
  }

  const passed = blockers.length === 0;
  const score = passed ? Math.max(70, 100 - warnings.length * 10) : Math.max(0, 40 - blockers.length * 15);

  return {
    passed,
    status: passed ? 'PASSED' : 'BLOCKED',
    score,
    blockers,
    warnings,
    newFindings,
    rulesChecked: SECURITY_RULES.length + PATCH_EXTRA_BLOCK_RULES.length + 4,
    scannedAt: new Date().toISOString()
  };
}
