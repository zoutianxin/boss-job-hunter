const WebSocket = require('ws');
const http = require('http');

const searchUrl = process.argv[2] || 'https://www.zhipin.com/web/geek/job?query=Java&city=101250100';

http.get('http://172.19.0.1:9222/json/list', (res) => {
  let data = '';
  res.on('data', chunk => data += chunk);
  res.on('end', () => {
    const tabs = JSON.parse(data);
    const boss = tabs.find(t => t.url.includes('zhipin.com'));
    if (!boss) {
      console.log('ERROR: Edge 浏览器中没有打开 BOSS 直聘');
      return;
    }
    const ws = new WebSocket(boss.webSocketDebuggerUrl);
    ws.on('open', () => {
      ws.send(JSON.stringify({
        id: 1,
        method: 'Runtime.evaluate',
        params: { expression: "window.location.href='" + searchUrl + "'" }
      }));
      setTimeout(() => {
        ws.send(JSON.stringify({
          id: 2,
          method: 'Runtime.evaluate',
          params: { expression: 'window.scrollTo(0, document.body.scrollHeight)' }
        }));
      }, 8000);
      setTimeout(() => {
        ws.send(JSON.stringify({
          id: 3,
          method: 'Runtime.evaluate',
          params: { expression: 'document.body.innerText' }
        }));
      }, 10000);
    });
    ws.on('message', (msg) => {
      const resp = JSON.parse(msg);
      if (resp.id === 3) {
        console.log(resp.result && resp.result.result && resp.result.result.value ? resp.result.result.value : 'empty');
        ws.close();
      }
    });
  });
});
