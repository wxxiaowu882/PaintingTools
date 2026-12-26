#!/usr/bin/env node
/**
 * preToolUse: 硬拦截 AskQuestion 弹框。
 * 口径：2026-11-20 / 11-21 / 12-26（用户看不到框内容；再犯=事故）。
 * matcher 已限定 AskQuestion → 本脚本默认一律 deny（含解析失败）。
 */
'use strict';

const fs = require('fs');

function deny(extra) {
  const msg =
    '已拦截 AskQuestion：本仓库永远禁止 Questions 弹框（用户看不到选项）。意见/候选写在聊天正文。';
  process.stdout.write(
    JSON.stringify({
      permission: 'deny',
      user_message: msg,
      agent_message:
        msg +
        (extra ? ' ' + extra : '') +
        ' 禁止再调用 AskQuestion；业务取舍只用正文编号选项。'
    })
  );
}

function main() {
  const raw = (() => {
    try {
      return fs.readFileSync(0, 'utf8');
    } catch {
      return '';
    }
  })();

  /* matcher=AskQuestion：进到本脚本就应拦；解析失败也不得放行 */
  let input = {};
  try {
    input = raw ? JSON.parse(raw) : {};
  } catch {
    deny('（payload 解析失败仍 deny）');
    return;
  }

  const toolName = String(input.tool_name || input.tool || input.name || 'AskQuestion');
  const isAsk =
    !toolName ||
    /^AskQuestion$/i.test(toolName) ||
    /askquestion/i.test(toolName) ||
    /ask[_-]?question/i.test(toolName);

  if (!isAsk) {
    process.stdout.write(JSON.stringify({ permission: 'allow' }));
    return;
  }

  deny();
}

main();
