#!/usr/bin/env node
/**
 * preToolUse: 硬拦截 AskQuestion 弹框（产品口径 2026-11-20 / 2026-11-21 再强调）。
 * 意见、候选、取舍一律写在对话正文；禁止 Questions UI。
 */
'use strict';

const fs = require('fs');

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function main() {
  let input = {};
  const raw = readStdin();
  try {
    input = raw ? JSON.parse(raw) : {};
  } catch {
    // fail-open only for unreadable payload; matcher 已限定 AskQuestion
    process.stdout.write(JSON.stringify({ permission: 'allow' }));
    return;
  }

  const toolName = String(input.tool_name || input.tool || input.name || '');
  const isAsk =
    /^AskQuestion$/i.test(toolName) ||
    /askquestion/i.test(toolName) ||
    /ask[_-]?question/i.test(toolName);

  if (!isAsk) {
    process.stdout.write(JSON.stringify({ permission: 'allow' }));
    return;
  }

  const msg =
    '已拦截 AskQuestion：本仓库禁止 Questions 弹框。请把意见/候选/利弊写在对话正文，等用户一句话拍板（如「用 B」）。';
  process.stdout.write(
    JSON.stringify({
      permission: 'deny',
      user_message: msg,
      agent_message:
        msg +
        ' 禁止先弹框再藏正文。业务取舍只用聊天编号选项；低级确认一律自己做。'
    })
  );
}

main();
