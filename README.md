# opencode-proxy

Bun 项目 OpenCode HTTP 服务器代理

```bash
bun i
bun run dev
```

### 环境变量

| 变量                    | 说明                    | 默认值   |
| ----------------------- | ----------------------- | -------- |
| `PROXY_PORT`            | 代理服务器端口          | 8080     |
| `UPSTREAM_PORT`         | OpenCode 服务器端口     | 18090    |
| `OPENCODE_BIN`          | OpenCode 可执行文件路径 | opencode |
| `HEALTH_CHECK_INTERVAL` | 健康检查间隔（毫秒）    | 500      |
| `HEALTH_CHECK_TIMEOUT`  | 健康检查超时（毫秒）    | 15000    |

### 自定义配置

```bash
PROXY_PORT=9090 UPSTREAM_PORT=4096 bun run start
```

## OpenCode API 代理

所有以 `/api/` 开头的请求（除了 `/api/projects` 和 `/api/projects/current`）都会被转发到 OpenCode 服务器

**示例：**

```bash
# 创建会话
curl -X POST http://localhost:8080/api/session \
  -H "Content-Type: application/json" \
  -d '{}'

# 列出所有会话
curl http://localhost:8080/api/session

# 发送消息
curl -X POST "http://localhost:8080/api/session/<SESSION_ID>/message" \
  -H "Content-Type: application/json" \
  -d '{
    "model": {
      "providerID": "opencode",
      "modelID": "minimax-m2.5-free"
    },
    "parts": [
      {
        "type": "text",
        "text": "你好"
      }
    ]
  }'
```

### SSE 事件流

```bash
GET /api/event
```

订阅 OpenCode 的服务器推送事件流

**示例：**

```bash
curl -N http://localhost:8080/api/event
```

## 测试

查看 [TESTING.md](./TESTING.md) 了解详细的测试指南

```bash
# 运行单元测试
bun test

# 运行特定测试
bun test src/__tests__/config.test.ts
```
