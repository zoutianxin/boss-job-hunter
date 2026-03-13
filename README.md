# Job Hunter Skill - 智能求职猎手

OpenClaw 平台的 BOSS 直聘自动投递技能。

## 功能

- 自动搜索 BOSS 直聘岗位
- 根据 JD 生成定制话术
- 自动投递（防封号延时）
- 支持指定投递数量

## 配置

编辑 `job-hunter-config.json` 配置文件：

```json
{
  "jobPreferences": {
    "keywords": ["Java 架构师", "高级 Java"],
    "cities": [
      { "code": "101250100", "name": "长沙" },
      { "code": "101280600", "name": "深圳" },
      { "code": "101280100", "name": "广州" },
      { "code": "101210700", "name": "南昌" }
    ],
    "dailyLimit": 30,
    "perSessionLimit": 15
  }
}
```

## 使用

### 触发词

- `找工作` - 搜索岗位并推荐
- `自动投递` - 自动投递（默认 15 个）
- `自动投递 N 个` - 指定数量投递

### 定时任务

可配置 cron 定时任务：
- 上午 10:00 自动投递
- 下午 15:00 自动投递

## 安装

1. 将 `job-hunter.skill` 文件放入 OpenClaw 的 skills 目录
2. 复制 `job-hunter-config.json` 到 OpenClaw 配置目录
3. 复制 `boss-auto-apply.js` 和 `morning-job-search.js` 脚本

## 依赖

- OpenClaw 平台
- BOSS 直聘网页版（需要保持登录状态）
- Node.js 环境

## 注意事项

- 投递间隔 40-80 秒随机延时（防封号）
- 建议每天不超过 30 个投递
- 定期更新 BOSS 直聘登录态

## License

MIT
