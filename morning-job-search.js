const WebSocket = require('ws');
const http = require('http');
const fs = require('fs');

// ============ 从配置文件读取 ============
const CONFIG_PATH = '/home/node/.openclaw/job-hunter-config.json';
const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));

const CITIES = config.jobPreferences.cities;
const KEYWORDS = config.jobPreferences.keywords;
const RESUME = config.resume;

// ============ CDP 搜索函数 ============
function searchJobs(searchUrl) {
  return new Promise((resolve) => {
    http.get('http://172.19.0.1:9222/json/list', (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        const tabs = JSON.parse(data);
        const boss = tabs.find(t => t.url.includes('zhipin.com'));
        if (!boss) {
          resolve([]);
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
            const text = resp.result && resp.result.result && resp.result.result.value;
            if (text) {
              // 解析岗位信息
              const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0);
              const jobs = [];
              let currentJob = {};
              
              for (let i = 0; i < lines.length; i++) {
                const line = lines[i];
                // 检测薪资行
                if (line.includes('K') && line.includes('薪')) {
                  if (currentJob.salary) jobs.push({...currentJob});
                  currentJob = { salary: line };
                  // 往前找公司名和岗位名
                  for (let j = i - 1; j >= Math.max(0, i - 5); j--) {
                    const prev = lines[j];
                    if (prev.includes('公司') || prev.includes('·') || prev.includes('科技') || prev.includes('网络') || prev.includes('信息')) {
                      if (!currentJob.company) currentJob.company = prev;
                    }
                    if (prev.includes('Java') || prev.includes('架构师') || prev.includes('开发') || prev.includes('专家')) {
                      if (!currentJob.title) currentJob.title = prev;
                    }
                  }
                  // 往后找经验/学历
                  for (let j = i + 1; j <= Math.min(lines.length - 1, i + 3); j++) {
                    const next = lines[j];
                    if (next.includes('年') || next.includes('本科') || next.includes('大专')) {
                      if (!currentJob.exp) currentJob.exp = next;
                    }
                  }
                }
              }
              if (currentJob.salary) jobs.push(currentJob);
              resolve(jobs.slice(0, 10));
            } else {
              resolve([]);
            }
            ws.close();
          }
        });
      });
    });
  });
}

// ============ 匹配打分 ============
function calculateMatch(job) {
  let score = 7;
  if (job.salary && (job.salary.includes('25-') || job.salary.includes('30-') || job.salary.includes('40'))) score += 2;
  if (job.exp && (job.exp.includes('5-10') || job.exp.includes('8-'))) score += 1;
  return Math.min(10, score);
}

// ============ 主函数 ============
async function main() {
  const now = new Date();
  const dateStr = now.toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' });
  const timeStr = now.toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai' });
  
  console.log('🦎 早安！开始搜索最新岗位...');
  console.log(`搜索时间：${dateStr} ${timeStr}`);
  console.log('');
  
  const allJobs = [];
  
  for (const city of CITIES) {
    for (const keyword of KEYWORDS) {
      const url = `https://www.zhipin.com/web/geek/job?query=${encodeURIComponent(keyword)}&city=${city.code}`;
      console.log(`搜索：${city.name} - ${keyword}`);
      const jobs = await searchJobs(url);
      jobs.forEach(job => {
        const score = calculateMatch(job);
        if (score >= 7) {
          allJobs.push({ city: city.name, keyword, ...job, score });
        }
      });
      await new Promise(r => setTimeout(r, 2000));
    }
  }
  
  console.log('');
  console.log(`共找到 ${allJobs.length} 个匹配岗位（≥7 分）`);
  console.log('');
  
  // 按城市分组
  const byCity = {};
  allJobs.forEach(item => {
    if (!byCity[item.city]) byCity[item.city] = [];
    byCity[item.city].push(item);
  });
  
  // 生成飞书消息
  let message = `🦎 **早安！今日岗位推荐**\n`;
  message += `📅 ${dateStr} ${timeStr}\n`;
  message += `📍 搜索城市：${CITIES.map(c => c.name).join('、')}\n\n`;
  message += `━━━ 推荐岗位（按匹配度） ━━━\n\n`;
  
  for (const [city, jobs] of Object.entries(byCity)) {
    if (jobs.length === 0) continue;
    jobs.sort((a, b) => b.score - a.score);
    message += `📍 **${city}** (${jobs.length}个)\n`;
    jobs.slice(0, 5).forEach((item, i) => {
      const rank = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : '  ';
      message += `${rank} ${i + 1}. ${item.title || item.keyword}\n`;
      if (item.company) message += `   🏢 ${item.company}\n`;
      if (item.salary) message += `   💰 ${item.salary}\n`;
      if (item.exp) message += `   📋 ${item.exp}\n`;
      message += `   ⭐ 匹配度：${item.score}/10\n\n`;
    });
  }
  
  message += `━━━ 投递话术 ━━━\n\n`;
  message += `\`\`\`\n`;
  message += `您好，我对这个岗位很感兴趣。\n\n`;
  message += `我有 12 年 Java 开发与架构经验，与贵司岗位要求高度匹配：\n\n`;
  message += `【技术匹配】\n`;
  message += `• 精通 Spring Boot/Cloud 微服务架构\n`;
  message += `• 熟悉 Redis/Kafka 等中间件，有高并发实战经验\n`;
  message += `• 熟悉 Docker/K8s 容器化部署\n\n`;
  message += `【项目亮点】\n`;
  message += `• 主导过千万级消息量 IM 系统架构（Netty+WebSocket+Redis+RocketMQ）\n`;
  message += `• 跨境支付系统对接新加坡 DBS 银行，T+1 自动对账零误差\n`;
  message += `• 搭建过亿级数据检索平台（Elasticsearch 秒级查询）\n\n`;
  message += `附件是我的简历，期待进一步沟通！谢谢！\n`;
  message += `\`\`\`\n\n`;
  message += `💬 回复 "继续" 搜索更多，或 "投递" 帮你生成简历。`;
  
  // 写入历史记录（job-hunter skill step 6）
  const historyContent = `# Job Hunter 投递历史

## ${dateStr} ${timeStr}

**求职者：** ${RESUME.name}
**经验：** ${RESUME.experience}年 Java
**邮箱：** ${RESUME.email}
**意向：** Java 架构师/技术专家

**搜索城市：** ${CITIES.map(c => c.name).join('、')}

---

## 推荐岗位

| 城市 | 岗位 | 公司 | 薪资 | 匹配度 | 状态 |
|------|------|------|------|--------|------|
${allJobs.slice(0, 20).map(j => `| ${j.city} | ${j.title || j.keyword} | ${j.company || '-'} | ${j.salary || '-'} | ${j.score}/10 | 待投递 |`).join('\n')}

---

## 下一步行动

${allJobs.slice(0, 5).map(j => `- [ ] 投递 ${j.company || j.city}（${j.title || j.keyword}）`).join('\n')}

---
`;
  
  fs.writeFileSync('/home/node/job-hunter-history.md', historyContent);
  console.log('✅ 历史记录已保存至：/home/node/job-hunter-history.md');
  console.log('');
  console.log(message);
}

main().catch(console.error);
