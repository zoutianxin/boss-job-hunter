const WebSocket = require('ws');
const http = require('http');
const fs = require('fs');

// 从配置文件读取
const CONFIG_PATH = '/home/node/.openclaw/job-hunter-config.json';
const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));

const searchUrl = process.argv[2];
const maxApply = parseInt(process.argv[3]) || config.jobPreferences.perSessionLimit || 5;

// 简历关键词映射（从 skill 读取或默认）
const RESUME_KEYWORDS = [
  { keys: ['IM', '聊天', '消息', 'WebSocket', 'Netty', '即时通讯'], match: '从 0 到 1 主导过 IM 系统架构，Netty+WebSocket+Redis 方案，单机 10 万并发' },
  { keys: ['支付', '金融', '银行', '跨境', '对账'], match: '做过跨境支付系统，对接新加坡 DBS 银行，T+1 自动对账零误差' },
  { keys: ['电商', 'SaaS', '多租户'], match: '熟悉 SaaS 多租户架构，有高并发电商系统经验' },
  { keys: ['大数据', '检索', 'Elasticsearch', 'ES', '海量'], match: '搭建过亿级数据检索平台，Elasticsearch 秒级检索' },
  { keys: ['微服务', 'SpringCloud', 'Dubbo'], match: '精通 SpringCloud 微服务架构，有高可用分布式系统经验' },
  { keys: ['团队', '管理', '带领', '指导'], match: '有团队管理经验，能带领团队完成核心系统架构' },
  { keys: ['高并发', '高性能', '高可用'], match: '有高并发系统实战经验，熟悉缓存、消息队列、分库分表' },
  { keys: ['物流', '供应链', '仓储'], match: '熟悉物流供应链系统，有相关架构经验' }
];

function generateGreeting(jdText) {
  const jdLower = jdText.toLowerCase();
  const matches = [];
  RESUME_KEYWORDS.forEach(h => {
    if (h.keys.some(k => jdLower.includes(k.toLowerCase()))) {
      matches.push(h.match);
    }
  });
  let greeting = '您好，我对这个岗位很感兴趣。我有 12 年 Java 开发与架构经验，';
  greeting += matches.length > 0 ? matches.slice(0, 2).join('；') + '。' : '主导过 IM 系统和跨境支付系统，擅长微服务和高并发。';
  greeting += '与贵司岗位高度匹配，期待沟通！';
  return greeting.length > 100 ? greeting.substring(0, 97) + '...' : greeting;
}

if (!searchUrl) {
  console.log('Usage: node boss-auto-apply.js <search-url> [max-apply-count]');
  process.exit(1);
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
function rand(min, max) { return Math.floor(Math.random() * (max - min + 1)) + min; }

function cdpSend(ws, id, expression) {
  return new Promise((resolve) => {
    const timeout = setTimeout(() => resolve('timeout'), 15000);
    const handler = (msg) => {
      const resp = JSON.parse(msg.toString());
      if (resp.id === id) {
        clearTimeout(timeout);
        ws.removeListener('message', handler);
        resolve(resp.result && resp.result.result ? resp.result.result.value : '');
      }
    };
    ws.on('message', handler);
    ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression } }));
  });
}

http.get('http://172.19.0.1:9222/json/list', (res) => {
  let data = '';
  res.on('data', chunk => data += chunk);
  res.on('end', async () => {
    const tabs = JSON.parse(data);
    const boss = tabs.find(t => t.url.includes('zhipin.com'));
    if (!boss) { console.log('ERROR: no boss tab in Edge'); return; }

    const ws = new WebSocket(boss.webSocketDebuggerUrl);
    
    ws.on('open', async () => {
      try {
        console.log('=== Navigating to search page ===');
        await cdpSend(ws, 100, "window.location.href='" + searchUrl + "'");
        await sleep(8000 + rand(1000, 3000));

        var pageText = await cdpSend(ws, 101, 'document.body.innerText.substring(0, 300)');
        if (pageText.indexOf('登录/注册') >= 0 && pageText.indexOf('消息') === -1) {
          console.log('ERROR: login expired, please login in Edge browser');
          ws.close();
          return;
        }

        console.log('=== Reading job list ===');
        var jobsData = await cdpSend(ws, 102, `
          var jobs = [];
          var cards = document.querySelectorAll('a.job-name');
          cards.forEach(function(el, i) {
            var wrap = el.closest('.job-card-wrap') || el.closest('.job-card-body') || el.parentElement.parentElement;
            var companyEl = wrap ? wrap.querySelector('a.boss-info, .company-name, .info-company') : null;
            var companyName = companyEl ? companyEl.innerText.trim() : '';
            var salaryEl = wrap ? wrap.querySelector('.salary') : null;
            var salary = salaryEl ? salaryEl.innerText.trim() : '';
            jobs.push({ index: i, name: el.innerText.trim(), company: companyName, salary: salary, href: el.href || '' });
          });
          JSON.stringify(jobs);
        `);

        var jobs = [];
        try { jobs = JSON.parse(jobsData); } catch(e) { console.log('Failed to parse jobs'); }
        console.log('Found ' + jobs.length + ' jobs');
        jobs.forEach(function(j) { console.log('  ' + j.name + ' | ' + j.company + ' | ' + j.salary); });

        var history = '';
        try { history = fs.readFileSync('/home/node/job-hunter-history.md', 'utf8'); } catch(e) {}

        // count today's applications
        var today = new Date().toISOString().split('T')[0];
        var todayCount = (history.match(new RegExp(today, 'g')) || []).length;
        if (todayCount >= 20) {
          console.log('Daily limit reached (20), stopping');
          ws.close();
          return;
        }
        var remainQuota = 20 - todayCount;
        var actualMax = Math.min(maxApply, remainQuota);
        console.log('Today applied: ' + todayCount + ', remaining quota: ' + remainQuota + ', will apply: ' + actualMax);

        var applied = 0;
        var skipped = 0;
        var failed = 0;
        var results = [];

        for (var i = 0; i < jobs.length && applied < actualMax; i++) {
          var job = jobs[i];
          
          if (job.company && history.includes(job.company)) {
            console.log('SKIP (history): ' + job.name + ' | ' + job.company);
            skipped++;
            continue;
          }

          console.log('\n--- Job ' + (i+1) + '/' + jobs.length + ': ' + job.name + ' | ' + job.company + ' | ' + job.salary + ' ---');
          
          try {
            // click job card
            var clickResult = await cdpSend(ws, 200 + i*10, `
              var names = document.querySelectorAll('a.job-name');
              if(names[${i}]) { names[${i}].click(); 'clicked' } else { 'not found' }
            `);
            if (clickResult !== 'clicked') { failed++; continue; }
            
            // wait for detail page to load (AJAX)
            await sleep(6000 + rand(1000, 2000));
            
            // wait until "加载中" disappears
            var loadingCheck = await cdpSend(ws, 200 + i*10 + 1, `
              var text = document.body.innerText;
              text.indexOf('加载中') >= 0 ? 'loading' : 'loaded'
            `);
            if (loadingCheck === 'loading') {
              console.log('Waiting for page to load...');
              await sleep(5000);
            }

            // read job detail for matching - try multiple selectors
            var detail = await cdpSend(ws, 201 + i*10, `
              var d = document.querySelector('.job-detail') 
                   || document.querySelector('.job-sec-text') 
                   || document.querySelector('.position-content')
                   || document.querySelector('[class*=\"detail\"]');
              if (!d) {
                // fallback: get all text from body
                d = document.body;
              }
              d ? d.innerText.substring(0, 1500) : 'no detail'
            `);
            console.log('JD: ' + (detail && detail.length > 150 ? detail.substring(0, 150) + '...' : detail));

            // check chat button
            var btnCheck = await cdpSend(ws, 202 + i*10, `
              var btn = document.querySelector('a.op-btn-chat');
              btn ? btn.innerText.trim() : 'not found'
            `);

            if (btnCheck === 'not found' || btnCheck === 'timeout') {
              console.log('NO CHAT BUTTON, skipping');
              failed++;
              continue;
            }

            // click chat
            await cdpSend(ws, 203 + i*10, `
              var btn = document.querySelector('a.op-btn-chat');
              if(btn) { btn.click(); 'clicked' } else { 'not found' }
            `);
            await sleep(4000 + rand(1000, 2000));

            // generate custom greeting
            var customGreeting = generateGreeting(detail);
            console.log('📝 Custom greeting: ' + customGreeting);

            // type greeting
            var greetingText = customGreeting.replace(/'/g, "\\'").replace(/\n/g, ' ');
            var typeResult = await cdpSend(ws, 204 + i*10, `
              var el = document.querySelector('.chat-input [contenteditable]')
                    || document.querySelector('[contenteditable]')
                    || document.querySelector('textarea');
              if(el) {
                el.focus();
                el.innerText = '${greetingText}';
                el.dispatchEvent(new Event('input', {bubbles:true}));
                el.dispatchEvent(new Event('change', {bubbles:true}));
                'typed'
              } else { 'input not found' }
            `);

            if (typeResult !== 'typed') {
              console.log('INPUT NOT FOUND, skipping');
              failed++;
              await cdpSend(ws, 205 + i*10, "window.location.href='" + searchUrl + "'");
              await sleep(8000);
              continue;
            }

            await sleep(1500 + rand(500, 1000));

            // send
            var sendResult = await cdpSend(ws, 206 + i*10, `
              var btns = Array.from(document.querySelectorAll('button, a, div'));
              var btn = btns.find(function(b) { return b.innerText.trim() === '发送'; });
              if(btn) { btn.click(); 'sent' } else { 'send not found' }
            `);

            if (sendResult === 'sent') {
              applied++;
              results.push({ name: job.name, company: job.company, salary: job.salary, status: 'success', greeting: customGreeting });
              console.log('SUCCESS: ' + job.name + ' | ' + job.company);
              fs.appendFileSync('/home/node/job-hunter-history.md',
                today + ' | ' + job.name + ' | ' + job.company + ' | ' + job.salary + ' | applied\n');
            } else {
              failed++;
              results.push({ name: job.name, company: job.company, salary: job.salary, status: 'send failed', greeting: customGreeting });
            }

            // back to search
            console.log('Returning to search page...');
            await cdpSend(ws, 207 + i*10, "window.location.href='" + searchUrl + "'");
            await sleep(10000 + rand(2000, 5000));  // wait for page to load

            // random delay 40-80s between applications (防封号)
            if (applied < actualMax) {
              var delay = rand(40000, 80000);
              console.log('⏱️  等待 ' + Math.round(delay/1000) + ' 秒（防封号）...');
              await sleep(delay);
            }
          } catch(e) {
            console.log('ERROR: ' + e.message);
            failed++;
            results.push({ name: job.name, company: job.company, status: 'error' });
            try {
              await cdpSend(ws, 290 + i, "window.location.href='" + searchUrl + "'");
              await sleep(8000);
            } catch(e2) {}
          }
        }

        console.log('\n=== REPORT ===');
        console.log('Applied: ' + applied);
        console.log('Skipped: ' + skipped);
        console.log('Failed: ' + failed);
        console.log('Total: ' + (applied + skipped + failed) + '/' + jobs.length);
        console.log('Today total: ' + (todayCount + applied) + '/20');
        console.log('\nDetails:');
        results.forEach(function(r) {
          console.log('  ' + r.status.toUpperCase() + ': ' + r.name + ' | ' + r.company + ' | ' + (r.salary || ''));
          if (r.greeting) console.log('    Greeting: ' + r.greeting);
        });
        ws.close();
      } catch(e) {
        console.error('Fatal: ' + e.message);
        ws.close();
      }
    });
  });
});
