# Opinfees Calculator

一个用于计算 Opinion 预测市场交易费用的 Web 应用。

🔗 **在线演示**: [opinfees.vercel.app](https://opinfees.vercel.app)

---

## ✨ 功能特性

- 🔍 **智能搜索** - 从 Neon 数据库快速搜索市场
- 📊 **真实订单簿** - 显示卖一到卖五的真实数据
- 💰 **费用计算** - 基于真实订单簿深度计算交易费用
- 🎯 **精准匹配** - 单个结果自动跳转，多个结果显示"猜你想查"
- 📱 **响应式设计** - 支持移动端和桌面端

---

## 🚀 快速开始

### 本地开发

```bash
# 安装依赖
npm install

# 配置环境变量
cp .env.example .env
# 编辑 .env 填入你的配置

# 启动开发服务器
npm run dev
```

访问 `http://localhost:5173`

---

## 📦 技术栈

### 前端
- React 18 + Vite 5
- Tailwind CSS 3
- Lucide React (图标)

### 后端
- Vercel Serverless Functions (Python)
- Neon Postgres (数据库)

### API
- Opinion OpenAPI

---

## 🗃️ 数据更新

由于 Vercel 地区限制，使用本地脚本手动更新市场数据：

```bash
# 配置 .env 文件
OPINION_API_KEY=你的API密钥
POSTGRES_URL=你的Neon数据库连接字符串

# 运行更新脚本
python local-update.py
```

详见 [LOCAL_UPDATE_GUIDE.md](./LOCAL_UPDATE_GUIDE.md)

---

## 📁 项目结构

```
tools/
├── api/                    # Serverless Functions
│   ├── search.py           # 搜索市场
│   ├── orderbook.py        # 获取订单簿
│   └── update-markets.py   # 更新市场数据（保留）
├── database/
│   └── schema.sql          # 数据库表结构
├── src/                    # React 前端
│   ├── app.jsx
│   ├── main.jsx
│   └── index.css
├── local-update.py         # 本地更新脚本
├── LOCAL_UPDATE_GUIDE.md   # 使用说明
├── vercel.json             # Vercel 配置
├── package.json
└── requirements.txt
```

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

## 🔧 环境变量

```env
# Opinion API Key
OPINION_API_KEY=你的API密钥

# Neon 数据库连接
POSTGRES_URL=postgresql://...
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

### 更新市场数据（需要认证，不常用）
```
GET /api/update-markets
Authorization: Bearer {CRON_SECRET}
```

---

## 🛠️ 部署

项目已配置自动部署到 Vercel：

1. 推送代码到 GitHub
2. Vercel 自动检测并部署
3. 配置 Neon 数据库
4. 设置环境变量
5. 本地运行更新脚本填充数据

---

## 📝 许可证

MIT License

---

## 🙏 致谢

- [Opinion](https://opinion.trade) - 提供 API
- [Vercel](https://vercel.com) - 托管平台
- [Neon](https://neon.tech) - Postgres 数据库
- [Tailwind CSS](https://tailwindcss.com) - UI 框架

---

**Made with ❤️ for Opinion traders**

