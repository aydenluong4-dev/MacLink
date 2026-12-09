'use strict';
const kind = window.agent.platform === 'win32' ? 'PC' : 'Mac';
document.getElementById('title').textContent = `Connect password for this ${kind}`;
document.getElementById('f').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('msg'), a = document.getElementById('pw').value, b = document.getElementById('pw2').value;
  msg.className = '';
  if (a !== b) { msg.textContent = 'The two passwords don\u2019t match.'; return; }
  const r = await window.agent.setConnectPassword(a);
  if (r.ok) { msg.className = 'ok'; msg.textContent = 'Saved! Connecting now asks for this password.'; } else msg.textContent = r.error;
});
