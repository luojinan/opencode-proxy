# opencode-proxy 测试指南

## 单元测试

### 运行测试

```bash
# 运行所有测试
bun test

# 运行特定测试文件
bun test src/__tests__/config.test.ts
bun test src/__tests__/logger.test.ts
bun test src/__tests__/proxy.test.ts
bun test src/__tests__/process-manager.test.ts
bun test src/__tests__/server.test.ts

# 监听模式
bun test --watch
```

### 测试覆盖

- **config.test.ts**: 配置加载和环境变量覆盖
- **logger.test.ts**: JSON 日志输出格式和流向
- **proxy.test.ts**: HTTP 代理和 SSE 代理逻辑
- **process-manager.test.ts**: opencode 进程生命周期管理
- **project-manager.test.ts**: 项目列表和当前项目查询
- **server.test.ts**: 服务器路由和集成测试

## 手动测试

### 前置条件

1. 确保 `opencode` 已安装并在 PATH 中
2. 启动代理服务：`bun run dev` 或 `bun run start`
3. 服务默认监听 `http://localhost:8080`

### 基础功能测试

#### 1. 健康检查

```bash
curl http://localhost:8080/api/global/health
```

**预期结果**：
```json
{"healthy":true,"version":"x.x.x"}
```

#### 2. 404 测试

```bash
curl http://localhost:8080/unknown-path
```

**预期结果**：
```
Not Found
```
状态码：404

### OpenCode API 测试

**重要提示**：所有涉及 `model` 参数的请求必须使用对象格式：
```json
{
  "model": {
    "providerID": "opencode",
    "modelID": "minimax-m2.5-free"
  }
}
```

#### 1. 查看可用 Provider 和模型

```bash
curl http://localhost:8080/api/config/providers
```

**预期结果**：返回 providers 列表和默认模型配置

#### 2. 创建会话

```bash
curl -X POST http://localhost:8080/api/session \
  -H "Content-Type: application/json" \
  -d '{}'
```

**预期结果**：返回 Session 对象，包含 `id` 字段

**保存 SESSION_ID**：从返回结果中提取 `id` 字段用于后续测试

#### 3. 同步消息测试

```bash
# 替换 <SESSION_ID> 为实际的会话 ID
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
        "text": "你好，请用一句话介绍人工智能"
      }
    ]
  }'
```

**预期结果**：返回包含 AI 回复的 Message 对象

**注意**：`model` 参数必须是对象格式，包含 `providerID` 和 `modelID` 字段

#### 4. SSE 事件流测试

**终端 1 - 监听事件流**：
```bash
curl -N http://localhost:8080/api/global/event
```

**终端 2 - 发送异步消息**：
```bash
curl -X POST "http://localhost:8080/api/session/<SESSION_ID>/prompt_async" \
  -H "Content-Type: application/json" \
  -d '{
    "model": {
      "providerID": "opencode",
      "modelID": "minimax-m2.5-free"
    },
    "parts": [
      {
        "type": "text",
        "text": "什么是机器学习？"
      }
    ]
  }'
```

**预期结果**：终端 1 实时显示 SSE 事件流

#### 5. 查询会话消息

```bash
curl "http://localhost:8080/api/session/<SESSION_ID>/message"
```

**预期结果**：返回该会话的所有消息列表

#### 6. 查询会话详情

```bash
curl "http://localhost:8080/api/session/<SESSION_ID>"
```

**预期结果**：返回会话详细信息

#### 7. 列出所有会话

```bash
curl http://localhost:8080/api/session
```

**预期结果**：返回所有会话的数组

### 项目管理测试

#### 1. 列出所有项目

```bash
curl http://localhost:8080/api/projects
```

**预期结果**：返回项目列表数组

#### 2. 获取当前项目

```bash
curl http://localhost:8080/api/projects/current
```

**预期结果**：返回当前项目信息，包含 `id`、`name`、`path` 等字段

### 完整测试脚本

创建 `test-manual.sh` 文件：

```bash
#!/bin/bash

set -e

PROXY_URL="http://localhost:8080"

echo "=== 1. 健康检查 ==="
curl -s "$PROXY_URL/api/global/health" | jq .
echo -e "\n"

echo "=== 2. 查看可用模型 ==="
curl -s "$PROXY_URL/api/config/providers" | jq '.providers[] | {id, name}'
echo -e "\n"

echo "=== 3. 创建会话 ==="
SESSION_RESPONSE=$(curl -s -X POST "$PROXY_URL/api/session" \
  -H "Content-Type: application/json" \
  -d '{}')
SESSION_ID=$(echo "$SESSION_RESPONSE" | jq -r '.id')
echo "会话 ID: $SESSION_ID"
echo -e "\n"

echo "=== 4. 发送消息 ==="
curl -s -X POST "$PROXY_URL/api/session/$SESSION_ID/message" \
  -H "Content-Type: application/json" \
  -d '{
    "model": {
      "providerID": "opencode",
      "modelID": "minimax-m2.5-free"
    },
    "parts": [
      {
        "type": "text",
        "text": "用一句话解释什么是 TypeScript"
      }
    ]
  }' | jq '.parts[] | select(.type == "text") | .text'
echo -e "\n"

echo "=== 5. 查询会话消息 ==="
curl -s "$PROXY_URL/api/session/$SESSION_ID/message" | jq 'length'
echo "消息数量"
echo -e "\n"

echo "=== 测试完成 ==="
```

运行脚本：
```bash
chmod +x test-manual.sh
./test-manual.sh
```

### 错误场景测试

#### 1. 上游服务不可用

停止 opencode 服务，然后测试：

```bash
curl http://localhost:8080/api/session
```

**预期结果**：
```json
{"error":"upstream unavailable"}
```
状态码：502

#### 2. 无效的会话 ID

```bash
curl "http://localhost:8080/api/session/invalid-id/message"
```

**预期结果**：上游返回的错误响应（通常是 404）

### 性能测试

#### 并发请求测试

使用 `ab` (Apache Bench) 或 `wrk` 进行压力测试：

```bash
# 使用 ab
ab -n 1000 -c 10 http://localhost:8080/api/global/health

# 使用 wrk
wrk -t4 -c100 -d30s http://localhost:8080/api/global/health
```

### 环境变量测试

测试不同的配置：

```bash
# 自定义端口
PROXY_PORT=9090 UPSTREAM_PORT=4096 bun run start

# 在另一个终端测试
curl http://localhost:9090/api/global/health
```

## 常见问题

### 测试失败排查

1. **端口冲突**：确保 8080 和 18090 端口未被占用
2. **opencode 未安装**：运行 `which opencode` 检查
3. **权限问题**：确保有执行 opencode 的权限
4. **网络问题**：检查防火墙设置

### 日志查看

服务日志以 JSON 格式输出：

```bash
# 启动服务并查看日志
bun run start 2>&1 | jq .

# 只看错误日志
bun run start 2>&1 | jq 'select(.level == "error")'
```

## CI/CD 集成

在 CI 环境中运行测试：

```yaml
# .github/workflows/test.yml 示例
name: Test
on: [push, pull_request]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - uses: oven-sh/setup-bun@v1
      - run: bun install
      - run: bun test
```
