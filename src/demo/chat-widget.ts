/**
 * A minimal chat box for the demo page. It calls POST /chat with the public demo key
 * and renders the Server-Sent Events stream. Model output is only ever set with
 * textContent, never as HTML.
 */
export function chatWidgetHtml(provider: string): string {
  const modeNote =
    provider === 'mock'
      ? 'Demo mode: answers come from a built-in stand-in model that picks a tool and quotes the help center. It runs the same tool loop, streaming and citations as the real Claude integration, without an API key.'
      : 'Answers come from Claude, using the help center and the tools below.';
  return `
<section>
<h2>Try the assistant</h2>
<p class="note">${modeNote}</p>
<p>
  <label>Signed in as
    <select id="customer">
      <option value="cust_alice">Alice (orders ORD-10042, ORD-10043)</option>
      <option value="cust_bob">Bob (order ORD-20001)</option>
    </select>
  </label>
  <button id="reset" type="button">New conversation</button>
</p>
<p id="examples"></p>
<div id="log" style="border:1px solid var(--line);border-radius:8px;padding:12px;min-height:120px;max-height:420px;overflow-y:auto"></div>
<form id="ask" style="display:flex;gap:8px;margin-top:8px">
  <input id="msg" autocomplete="off" maxlength="4000" placeholder="Ask about billing, deployments, your order..." style="flex:1;padding:8px;border:1px solid var(--line);border-radius:6px;background:var(--bg);color:var(--fg)">
  <button type="submit">Send</button>
</form>
<p class="muted">Bob can’t look up Alice’s orders: the order tool only sees the signed-in customer’s own orders.</p>
</section>
<script>
(function () {
  var KEY = ${JSON.stringify(process.env.DEMO_API_KEY ?? '').replace(/</g, '\\u003c')};
  var log = document.getElementById('log'), form = document.getElementById('ask'), input = document.getElementById('msg');
  var customer = document.getElementById('customer'), conversationId = null, busy = false;
  var examples = ['How do I get a refund?', 'Where is my order ORD-10042?', 'How do I add a custom domain?', 'I want to talk to a human'];
  examples.forEach(function (q) {
    var b = document.createElement('button'); b.type = 'button'; b.textContent = q; b.style.margin = '0 6px 6px 0';
    b.onclick = function () { input.value = q; form.requestSubmit(); };
    document.getElementById('examples').appendChild(b);
  });
  function line(who, text, muted) {
    var p = document.createElement('p'); var b = document.createElement('strong'); b.textContent = who + ': ';
    var span = document.createElement('span'); span.textContent = text || '';
    if (muted) p.className = 'muted';
    p.appendChild(b); p.appendChild(span); log.appendChild(p); log.scrollTop = log.scrollHeight; return span;
  }
  document.getElementById('reset').onclick = function () { conversationId = null; log.textContent = ''; };
  customer.onchange = function () { conversationId = null; log.textContent = ''; };
  form.onsubmit = async function (e) {
    e.preventDefault();
    var text = input.value.trim(); if (!text || busy) return;
    busy = true; input.value = ''; line('You', text);
    var answer = line('Assistant', '');
    try {
      var res = await fetch('/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': KEY, 'x-customer-id': customer.value },
        body: JSON.stringify(conversationId ? { conversationId: conversationId, message: text } : { message: text })
      });
      if (!res.ok) { answer.textContent = 'Error ' + res.status + ': ' + (await res.text()).slice(0, 200); return; }
      var reader = res.body.getReader(), decoder = new TextDecoder(), buf = '';
      for (;;) {
        var r = await reader.read(); if (r.done) break;
        buf += decoder.decode(r.value, { stream: true });
        var parts = buf.split('\\n\\n'); buf = parts.pop();
        parts.forEach(function (block) {
          var ev = null, data = '';
          block.split('\\n').forEach(function (l) {
            if (l.indexOf('event: ') === 0) ev = l.slice(7);
            else if (l.indexOf('data: ') === 0) data += l.slice(6);
          });
          if (!ev) return;
          var d = {}; try { d = JSON.parse(data || '{}'); } catch (_) {}
          if (ev === 'conversation') conversationId = d.id;
          else if (ev === 'text') { answer.textContent += d.delta; log.scrollTop = log.scrollHeight; }
          else if (ev === 'tool_call') line('Tool', d.name + ' ' + JSON.stringify(d.input), true);
          else if (ev === 'sources' && d.sources && d.sources.length)
            line('Sources', d.sources.map(function (s) { return '[' + s.n + '] ' + s.title + (s.heading ? ' > ' + s.heading : ''); }).join('  '), true);
          else if (ev === 'error') line('Error', d.message, true);
        });
      }
    } catch (err) {
      answer.textContent = 'The demo may be waking up. Try again in a moment.';
    } finally { busy = false; }
  };
})();
</script>`;
}
