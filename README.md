# Opinfees Calculator

一个用于计算 Opinion 预测市场交易费用的 Web 应用。

## 🚀 快速开始


### 本地开发

```bash
# 安装依赖
npm install
pip install -r requirements.txt

# 配置环境变量
cp .env.example .env
# 编辑 .env 填入你的 API Key

# 启动开发服务器
vercel dev
```

访问 `http://localhost:3000`

---

## 📋 功能特性

- ✅ **实时搜索** - 从数据库快速搜索市场
- ✅ **真实订单簿** - 显示卖一到卖五的真实数据
- ✅ **费用计算** - 基于真实订单簿深度计算交易费用
- ✅ **自动更新** - 每小时自动更新市场数据
- ✅ **响应式设计** - 支持移动端和桌面端

---

## 🏗️ 技术栈

### 前端
- React 18
- Vite 5
- Tailwind CSS 3
- Lucide React (图标)

### 后端
- Vercel Serverless Functions (Python)
- Vercel Postgres (数据库)
- Vercel Cron (定时任务)

### API
- Opinion OpenAPI

---

## 📊 架构

```
Vercel Cron (每小时)
    ↓
更新市场数据 → Postgres 数据库
    ↓
用户搜索 → 查询数据库 → 显示结果
    ↓
选择 Yes/No → 获取订单簿 → 计算费用
```

---

## 🔧 环境变量

需要配置以下环境变量：

```env
# Opinion API Key
OPINION_API_KEY=your_api_key_here

# Cron 安全密钥
CRON_SECRET=your_random_secret_here

# Postgres 数据库（Vercel 自动生成）
POSTGRES_URL=postgresql://...
```

详见 [.env.example](./.env.example)

---

## 📁 项目结构

```
tools/
├── api/                    # Serverless Functions
│   ├── update-markets.py   # 更新市场数据
│   ├── search.py           # 搜索市场
│   └── orderbook.py        # 获取订单簿
├── database/
│   └── schema.sql          # 数据库表结构
├── src/                    # React 前端
│   ├── app.jsx
│   ├── main.jsx
│   └── index.css
├── vercel.json             # Vercel 配置
├── package.json
└── requirements.txt
```

---

## 📖 文档

- [完整部署教程](./DEPLOYMENT_TUTORIAL.md) - 从零开始的详细步骤
- [Postgres 部署指南](./POSTGRES_DEPLOY_GUIDE.md) - 数据库配置详解
- [数据库方案说明](./DATABASE_SOLUTION.md) - 架构设计说明

---

## 🎯 使用流程

1. **搜索市场** - 输入关键词（如 "bitcoin"）
2. **选择市场** - 从搜索结果中选择
3. **选择子市场** - 如果有子市场，选择具体的
4. **选择方向** - 点击 Yes 或 No
5. **查看费用** - 显示真实订单簿和计算的费用

---

## 💰 费用计算公式

```
Fee = max(Notional × 8% × p(1-p) × 0.9, $0.5)
```

其中：
- `Notional`: 交易金额（价格 × 数量）
- `8%`: 基础费率
- `p(1-p)`: 概率因子
- `0.9`: 返佣折扣（10% 返佣）
- `$0.5`: 最低费用

---

## 🔄 数据更新

### 自动更新（推荐）

- **Vercel Pro**: Vercel Cron 每小时自动运行
- **免费版**: 使用外部 Cron 服务（如 cron-job.org）

### 手动更新

```bash
curl -X GET "https://your-app.vercel.app/api/update-markets" \
  -H "Authorization: Bearer your_cron_secret"
```

---

## 📊 API 端点

### 搜索市场
```
GET /api/search?q=bitcoin
```

### 获取订单簿
```
GET /api/orderbook?token_id=xxx
```

### 更新市场数据（需要认证）
```
GET /api/update-markets
Authorization: Bearer {CRON_SECRET}
```

---

## 🐛 故障排查

### 搜索不到市场

1. 检查数据库是否有数据：
```sql
SELECT COUNT(*) FROM markets;
```

2. 手动触发数据更新（见上方）

### 订单簿显示 "API 繁忙"

1. 等待几秒后重试
2. 检查 OPINION_API_KEY 是否有效
3. 查看 Vercel 函数日志

---

## 📝 许可证

MIT License

---

## 🙏 致谢

- [Opinion](https://opinion.trade) - 提供 API
- [Vercel](https://vercel.com) - 托管平台
- [Tailwind CSS](https://tailwindcss.com) - UI 框架

---

## 📞 支持

如有问题，请查看：
- [部署教程](./DEPLOYMENT_TUTORIAL.md)
- [Vercel 文档](https://vercel.com/docs)
- [GitHub Issues](https://github.com/YOUR_USERNAME/opinfees-calculator/issues)

---

**Made with ❤️ for Opinion traders**

