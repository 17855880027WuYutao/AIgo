const express = require('express');
const { runPythonScript } = require('../services/pythonRunner');
const { generateSocraticReply } = require('../services/socraticEngine');
const { analyzeTelemetry } = require('../services/telemetryAnalyzer');

const router = express.Router();

router.get('/health', (req, res) => {
  res.json({ ok: true, service: 'algopulse-server', desktop: process.env.ALGOPULSE_DESKTOP === '1', timestamp: Date.now() });
});

router.get('/problems', async (req, res) => {
  try {
    const data = await runPythonScript('problems.py', {});
    res.json({ ok: true, problems: data });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/analyze', async (req, res) => {
  const { code, problemId, input, tests, entryPoint, referenceCode, reviewInput, sampleProblemId, previousTransferInputs } = req.body || {};
  try {
    const result = await runPythonScript('ast_analyzer.py', {
      analyze: true, code, problem_id: problemId, input, tests, entry_point: entryPoint, reference_code: referenceCode,
      review_input: reviewInput, sample_problem_id: sampleProblemId, previous_transfer_inputs: previousTransferInputs,
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, error: '分析未完成，请缩小输入后重试。' });
  }
});

router.post('/performance', async (req, res) => {
  const { code, problemId, inputs, entryPoint } = req.body || {};
  try {
    const result = await runPythonScript('performance_report.py', {
      code, problem_id: problemId, inputs, entry_point: entryPoint,
    }, 6500);
    res.status(result.ok ? 200 : 400).json(result);
  } catch {
    res.status(500).json({ ok: false, error: '测量未完成，请缩小输入规模后重试。' });
  }
});

router.post('/trace', async (req, res) => {
  try {
    const { code, problemId, customInput } = req.body || {};
    const result = await runPythonScript('py_tracer.py', {
      code: code || '',
      problem_id: problemId || 'binary_search',
      custom_input: customInput ?? null,
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message, steps: [] });
  }
});

router.post('/diagnose', async (req, res) => {
  try {
    const { code, problemId } = req.body || {};
    const result = await runPythonScript('ast_analyzer.py', {
      code: code || '',
      problem_id: problemId || 'binary_search',
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/tutor', async (req, res) => {
  try {
    const result = await generateSocraticReply(req.body || {});
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/telemetry', (req, res) => {
  const { telemetry, diagnosisHistory } = req.body || {};
  const report = analyzeTelemetry(telemetry, diagnosisHistory);
  res.json({ ok: true, report });
});

router.post('/test-llm', async (req, res) => {
  const { apiKey, baseUrl, model } = req.body || {};
  if (!apiKey || !apiKey.trim()) {
    return res.status(400).json({ ok: false, error: '请先填写 API Key' });
  }
  const cleanUrl = (baseUrl || 'https://api.deepseek.com/v1').replace(/\/+$/, '');
  const cleanModel = (model || 'deepseek-chat').trim();

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const resp = await fetch(`${cleanUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey.trim()}`,
      },
      body: JSON.stringify({
        model: cleanModel,
        messages: [{ role: 'user', content: 'Hi, reply with OK only.' }],
        max_tokens: 10,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!resp.ok) {
      const text = await resp.text();
      return res.status(400).json({ ok: false, error: `HTTP ${resp.status}: ${text.slice(0, 150)}` });
    }
    const data = await resp.json();
    const content = data?.choices?.[0]?.message?.content || 'OK';
    res.json({ ok: true, message: `连接成功 (${cleanModel}): ${content}` });
  } catch (err) {
    res.status(500).json({ ok: false, error: `连接失败: ${err.message}` });
  }
});

module.exports = router;
