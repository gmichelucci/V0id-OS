import type { NextApiRequest, NextApiResponse } from 'next';
import fs from 'node:fs';
import path from 'node:path';
import { V0ID_ROOT, getNexus, getGuardModule, getScannerModule, resolveProjectDir } from '../../lib/v0idServer';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const nexus = await getNexus();
    const guard = await getGuardModule();
    const scanner = await getScannerModule();

    // GET: Postura real de cibersegurança (0-100), integridade da hash-chain e eventos
    if (req.method === 'GET') {
      const events = nexus.getSecurityEvents(80);
      const auditChain = nexus.verifySecurityAuditChain();
      const posture = scanner.evaluateSecurityPosture(V0ID_ROOT, auditChain.valid);
      const checkMap = Object.fromEntries((posture.checks || []).map((c: any) => [c.id, Boolean(c.ok)]));
      return res.status(200).json({
        success: true,
        score: posture.score,
        checks: posture.checks,
        auditChain,
        guardrails: {
          loopbackBinding: Boolean(checkMap.loopback),
          csrfMiddleware: Boolean(checkMap.csrf),
          cspHeaders: Boolean(checkMap.csp),
          rateLimiting: Boolean(checkMap.ratelimit),
          commandFirewall: Boolean(checkMap.firewall),
          dlpRedaction: Boolean(checkMap.dlp),
          ssrfGuard: Boolean(checkMap.ssrf),
          promptInjectionFirewall: Boolean(checkMap.prompt_inj),
          tamperEvidentLogs: auditChain.valid
        },
        events,
        stats: {
          totalEvents: events.length,
          blocked: events.filter((e: any) => e.action_taken === 'blocked' || e.action_taken === 'denied').length,
          approved: events.filter((e: any) => e.action_taken === 'approved').length,
          scans: events.filter((e: any) => e.category === 'SAST_SCAN' || e.category === 'NPM_AUDIT').length
        }
      });
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

    const { action = 'run_scan', projectId = 'v0id', targetPath, testType, testInput } = req.body || {};

    // 1. SAST 18 REGRAS NO PROJETO ATIVO (escopado a projetos cadastrados ou V0ID_ROOT)
    if (action === 'run_scan' || action === 'run_semgrep') {
      const activeProjDir = (await resolveProjectDir(String(projectId))) || V0ID_ROOT;
      let projDir = activeProjDir;
      if (targetPath) {
        const resolvedTarget = path.resolve(String(targetPath));
        const inActive = !path.relative(activeProjDir, resolvedTarget).startsWith('..') && !path.isAbsolute(path.relative(activeProjDir, resolvedTarget));
        const inRoot = !path.relative(V0ID_ROOT, resolvedTarget).startsWith('..') && !path.isAbsolute(path.relative(V0ID_ROOT, resolvedTarget));
        if (!inActive && !inRoot) {
          return res.status(403).json({ success: false, error: 'Escaneamento restrito ao projeto ativo ou raiz do V0id.' });
        }
        if (fs.existsSync(resolvedTarget)) projDir = resolvedTarget;
      }

      const { scannedFiles, findings } = scanner.runStaticSecurityAudit(projDir);
      const criticalCount = findings.filter((f: any) => f.severity === 'critical').length;
      const highCount = findings.filter((f: any) => f.severity === 'high').length;
      const mediumCount = findings.filter((f: any) => f.severity === 'medium').length;
      const severity = criticalCount > 0 ? 'critical' : (highCount > 0 ? 'warn' : 'info');

      nexus.logSecurityEvent({
        projectId: String(projectId),
        severity,
        category: 'SAST_SCAN',
        detail: `SAST (${scanner.SECURITY_RULES.length} regras) em ${projDir}: ${scannedFiles} arquivos, ${findings.length} achados (${criticalCount} críticos, ${highCount} altos, ${mediumCount} médios).`,
        actionTaken: findings.length === 0 ? 'clean' : 'reported'
      });

      return res.status(200).json({
        success: true,
        target: projDir,
        scannedFiles,
        rulesCount: scanner.SECURITY_RULES.length,
        vulnerabilitiesCount: findings.length,
        criticalCount,
        highCount,
        mediumCount,
        findings: findings.slice(0, 120),
        status: findings.length === 0 ? 'PASSOU (0 ACHADOS)' : `${findings.length} ACHADO(S)`,
        risk: criticalCount > 0 ? 'CRÍTICO' : (highCount > 0 ? 'ALTO' : (mediumCount > 0 ? 'ATENÇÃO' : 'SEGURO')),
        events: nexus.getSecurityEvents(80),
        auditChain: nexus.verifySecurityAuditChain()
      });
    }

    // 2. AUDITORIA REAL DE CVEs EM DEPENDÊNCIAS (npm audit --json)
    if (action === 'npm_audit') {
      const projDir = (await resolveProjectDir(String(projectId))) || V0ID_ROOT;
      // Para v0id, checa ui-launcher onde ficam as dependências Next.js/React
      const targetDir = (String(projectId).toLowerCase() === 'v0id' && fs.existsSync(path.join(V0ID_ROOT, 'ui-launcher', 'package-lock.json')))
        ? path.join(V0ID_ROOT, 'ui-launcher')
        : projDir;

      const result = await scanner.runNpmAudit(targetDir);
      if (!result.ok) {
        return res.status(200).json({ success: false, error: result.error });
      }

      const meta = result.summary || { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 };
      const advisories = result.advisories || [];

      nexus.logSecurityEvent({
        projectId: String(projectId),
        severity: meta.critical > 0 ? 'critical' : (meta.high > 0 ? 'warn' : 'info'),
        category: 'NPM_AUDIT',
        detail: `npm audit em ${targetDir}: ${meta.total || 0} CVEs (${meta.critical || 0} crit, ${meta.high || 0} high, ${meta.moderate || 0} mod).`,
        actionTaken: (meta.critical || 0) + (meta.high || 0) > 0 ? 'reported' : 'clean'
      });

      return res.status(200).json({
        success: true,
        targetDir,
        summary: meta,
        advisories,
        events: nexus.getSecurityEvents(80),
        auditChain: nexus.verifySecurityAuditChain()
      });
    }

    // 3. SIMULADOR INTERATIVO AO VIVO DO SECURITY GUARD (Command Firewall, SSRF, Prompt Injection, DLP)
    if (action === 'test_firewall') {
      const input = String(testInput || '');
      if (testType === 'url') {
        const resUrl = await guard.validateOutboundUrl(input, { allowLocalhost: false });
        return res.status(200).json({ success: true, testType: 'url', result: resUrl });
      }
      if (testType === 'prompt') {
        const resPrompt = guard.scanUntrustedContent(input, 'simulator');
        return res.status(200).json({ success: true, testType: 'prompt', result: resPrompt });
      }
      if (testType === 'dlp') {
        const redacted = guard.redactSecrets(input);
        return res.status(200).json({ success: true, testType: 'dlp', result: { redacted, changed: redacted !== input } });
      }
      const verdict = guard.analyzeCommand(input, { selfPid: process.pid, parentPid: process.ppid });
      return res.status(200).json({ success: true, testType: 'command', result: verdict });
    }

    // 4. VERIFICAR INTEGRIDADE SHA-256 DO AUDIT LOG
    if (action === 'verify_chain') {
      const auditChain = nexus.verifySecurityAuditChain();
      return res.status(200).json({ success: true, auditChain });
    }

    return res.status(400).json({ error: 'Ação não suportada' });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
}
