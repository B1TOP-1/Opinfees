# 本地更新市场数据指南

由于 Vercel 服务器地区限制，我们使用本地脚本手动更新市场数据。

---

## 📋 前置准备

### 1. 安装 Python 依赖

```bash
pip install -r requirements.txt
pip install python-dotenv
```

### 2. 配置环境变量

在 `tools` 目录创建 `.env` 文件：

```env
# Opinion API Key
OPINION_API_KEY=你的API密钥

# Neon 数据库连接字符串
POSTGRES_URL=postgresql://用户名:密码@主机地址/数据库名?sslmode=require
```

**获取 Neon 数据库连接字符串：**
1. 访问 https://console.neon.tech/
2. 选择你的项目
3. 点击 **Connection Details**
4. 复制 **Connection String**（选择 Pooled connection）
5. 粘贴到 `.env` 文件的 `POSTGRES_URL` 中

### 3. 初始化数据库表

在 Neon 控制台的 **SQL Editor** 中运行 `database/schema.sql` 的内容。

---

## 🚀 使用方法

### 每天更新一次数据

```bash
cd tools
python local-update.py
```

### 预期输出

```
==================================================
🚀 Opinion 市场数据更新工具
==================================================
📡 正在获取市场数据...
✅ 成功获取 45 个市场

💾 正在更新数据库...
✅ 数据库更新成功！
   总计: 127 个市场
   新增: 5
   更新: 42
   删除: 2

==================================================
✨ 更新完成！
==================================================
```

---

## 🔐 配置 Vercel 环境变量

在 Vercel Dashboard 中配置以下环境变量：

1. 访问 https://vercel.com/dashboard
2. 进入你的项目 `opinfees`
3. 进入 **Settings** → **Environment Variables**
4. 添加：

   **POSTGRES_URL**
   - Value: 你的 Neon 数据库连接字符串
   - Environment: Production, Preview, Development

   **OPINION_API_KEY**（可选，如果不想暴露）
   - Value: 你的 Opinion API Key
   - Environment: Production, Preview, Development

5. 重新部署项目

---

## ⏰ 自动化更新（可选）

### 方法 1: Windows 任务计划程序

1. 打开 **任务计划程序**
2. 创建基本任务
3. 触发器：每天
4. 操作：启动程序
   - 程序：`python`
   - 参数：`D:\predictbot\tools\local-update.py`
   - 起始于：`D:\predictbot\tools`

### 方法 2: Linux/Mac Cron

```bash
# 每天早上 9 点运行
0 9 * * * cd /path/to/tools && python local-update.py >> /tmp/market-update.log 2>&1
```

---

## 🔍 故障排查

### 错误: OPINION_API_KEY 未设置

检查 `.env` 文件是否存在且配置正确。

### 错误: 地区限制

确保你的网络可以访问 Opinion API（不在中国、美国或受限地区）。

### 错误: 数据库连接失败

1. 检查 Neon 数据库是否在运行
2. 确认连接字符串正确（包含 `?sslmode=require`）
3. 确认网络可以访问 Neon

---

## 📊 验证数据

运行成功后，访问你的网站搜索测试：

```
https://opinfees.vercel.app
```

输入关键词（如 "bitcoin"）应该能看到搜索结果。

---

## 💡 提示

- 建议每天运行一次，保持数据新鲜
- 脚本会自动删除 24 小时未见的市场
- 所有更新都会记录在 `update_logs` 表中
- API Key 不会暴露给前端用户
