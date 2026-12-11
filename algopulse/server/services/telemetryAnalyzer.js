/**
 * Multi-layered Anti-Cheat ("防小贼") Telemetry Analyzer & 5-axis Cognitive Radar calculator.
 */

function analyzeTelemetry(telemetry = {}, diagnosisHistory = []) {
  const {
    totalKeystrokes = 0,
    totalTypedChars = 0,
    backspaceCount = 0,
    blockedPasteAttempts = 0,
    blockedPasteChars = 0,
    pasteCount = 0,
    pastedChars = 0,
    tabSwitchCount = 0,
    postSwitchBurstCount = 0,
    runCount = 0,
    debugIterations = 0,
    firstTryAllPassed = false,
    quizResult = null, // null | 'passed' | 'failed'
    eventLog = [],
  } = telemetry;

  const totalChars = Math.max(1, totalTypedChars + pastedChars);
  const pasteRatio = Math.min(1, pastedChars / totalChars);
  const revisionRatio =
    totalKeystrokes > 0 ? Math.round((backspaceCount / totalKeystrokes) * 100) : 0;

  let integrityScore = 100;
  const flags = [];

  // 1. Blocked paste attempts (strict mode caught a thief trying to paste)
  if (blockedPasteAttempts > 0) {
    const penalty = Math.min(40, blockedPasteAttempts * 18);
    integrityScore -= penalty;
    flags.push(
      `已主动拦截 ${blockedPasteAttempts} 次大段外部代码粘贴/拖入（共拦截 ${blockedPasteChars} 字符），防止直接复制答案。`
    );
  }

  // 2. Allowed/partial pastes (when strict mode off or short paste)
  if (pastedChars > 25) {
    integrityScore -= Math.round(pasteRatio * 35);
    flags.push(
      `检测到 ${pasteCount} 次局部粘贴（${pastedChars} 字符，占总输入 ${Math.round(pasteRatio * 100)}%）。`
    );
  }

  // 3. Tab switching & post-switch burst transcription (looking at AI/phone & typing fast without backspaces)
  if (tabSwitchCount >= 2) {
    integrityScore -= Math.min(20, (tabSwitchCount - 1) * 6);
    flags.push(`编码期间切换窗口/标签页 ${tabSwitchCount} 次，存在对照外部参考风险。`);
  }

  if (postSwitchBurstCount > 0) {
    integrityScore -= Math.min(30, postSwitchBurstCount * 15);
    flags.push(
      `检测到 ${postSwitchBurstCount} 次切屏返回后的“零退格高速突击输入”，疑似照抄外部答案。`
    );
  }

  // 4. First-try instant AC without iterative debugging or revisions
  if (firstTryAllPassed && totalKeystrokes < 20 && debugIterations <= 1) {
    integrityScore -= 18;
    flags.push('首次运行即全量通过且缺乏渐进思考与修改痕迹，已触发代码归属权抽查。');
  }

  // 5. Authorship micro-quiz outcome
  if (quizResult === 'failed') {
    integrityScore -= 25;
    flags.push('代码归属权微核验未通过：未能准确解释所提交代码的核心边界逻辑。');
  } else if (quizResult === 'passed') {
    integrityScore += 8;
    flags.push('已通过代码归属权微核验，确认理解核心算法逻辑。');
  }

  // Healthy coding bonus
  if (
    blockedPasteAttempts === 0 &&
    postSwitchBurstCount === 0 &&
    totalKeystrokes >= 25 &&
    revisionRatio >= 5
  ) {
    integrityScore += 4;
  }

  integrityScore = Math.max(10, Math.min(100, Math.round(integrityScore)));

  let riskLevel = 'low';
  let status = 'healthy';
  let badgeText = '自主编码轨迹正常';

  if (integrityScore < 60 || quizResult === 'failed') {
    riskLevel = 'high';
    status = 'warning';
    badgeText = '高风险 · 疑似抄袭/搬运';
  } else if (
    integrityScore < 85 ||
    blockedPasteAttempts > 0 ||
    postSwitchBurstCount > 0 ||
    tabSwitchCount >= 2
  ) {
    riskLevel = 'medium';
    status = 'caution';
    badgeText = '中风险 · 需完成逻辑核验';
  }

  if (flags.length === 0) {
    flags.push('键盘敲击节奏自然、存在正常退格修正与调试迭代，未发现搬运代写迹象。');
  }

  const needsAuthorshipVerification =
    quizResult !== 'passed' &&
    (riskLevel !== 'low' ||
      blockedPasteAttempts > 0 ||
      tabSwitchCount >= 2 ||
      postSwitchBurstCount > 0 ||
      firstTryAllPassed);

  // 5-axis Cognitive Radar (0-100)
  const bugCounts = {};
  for (const item of diagnosisHistory) {
    const bt = item?.bug_type || 'UNKNOWN';
    bugCounts[bt] = (bugCounts[bt] || 0) + 1;
  }

  const boundaryPenalty =
    ((bugCounts.OFF_BY_ONE || 0) + (bugCounts.INDEX_OUT_OF_BOUNDS || 0)) * 12;
  const pointerPenalty =
    ((bugCounts.POINTER_LOSS || 0) + (bugCounts.WRONG_POINTER_DIRECTION || 0)) * 14;
  const recursionPenalty =
    ((bugCounts.MISSING_BASE_CASE || 0) + (bugCounts.INFINITE_LOOP || 0)) * 14;
  const logicPenalty = (bugCounts.WRONG_RETURN_LOGIC || 0) * 10;
  const passedBonus = (bugCounts.PASSED || 0) * 8;

  const clamp = (val) => Math.max(30, Math.min(98, Math.round(val)));

  const radar = [
    { axis: '边界思维', score: clamp(86 - boundaryPenalty + passedBonus) },
    { axis: '指针与内存', score: clamp(85 - pointerPenalty + passedBonus) },
    { axis: '递归分解', score: clamp(84 - recursionPenalty + passedBonus) },
    { axis: '逻辑严谨度', score: clamp(88 - logicPenalty + passedBonus) },
    { axis: '独立编码度', score: clamp(integrityScore) },
  ];

  return {
    originalityScore: integrityScore,
    integrityScore,
    riskLevel,
    status,
    badgeText,
    pasteRatio: Math.round(pasteRatio * 100),
    revisionRatio,
    needsAuthorshipVerification,
    stats: {
      totalKeystrokes,
      totalTypedChars,
      backspaceCount,
      blockedPasteAttempts,
      blockedPasteChars,
      pasteCount,
      pastedChars,
      tabSwitchCount,
      postSwitchBurstCount,
      runCount,
      debugIterations,
    },
    flags,
    eventLog: Array.isArray(eventLog) ? eventLog.slice(-40) : [],
    radar,
  };
}

module.exports = { analyzeTelemetry };
