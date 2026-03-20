# OpenCode Proxy 架构文档

## 系统架构图

```mermaid
graph TB
    subgraph Client["客户端层 (Client)"]
        C[HTTP/SSE 请求<br/>Port: 8080]
    end

    subgraph ProxyServer["代理服务器层 (Proxy Server)"]
        Server["server.ts<br/>HTTP Server<br/>• Bun.serve (Port: 8080)<br/>• 路由管理<br/>• 请求分发"]
        Proxy["proxy.ts<br/>代理层<br/>• proxyRequest()<br/>• proxySSE()<br/>• 路径转换 (/api → /)"]
        ProjectMgr["project-manager.ts<br/>项目管理<br/>• listProjects()<br/>• getCurrentProject()<br/>• 项目信息获取"]
    end

    subgraph Upstream["上游服务层 (Upstream Service)"]
        OpenCode["OpenCode 服务<br/>Port: 18090<br/>• /global/health<br/>• /global/event<br/>• /project<br/>• /project/current"]
    end

    subgraph ProcessMgr["进程管理层 (Process Manager)"]
        PM["process-manager.ts<br/>进程控制<br/>• spawnOpencode()<br/>• waitForReady()<br/>• killOpencode()"]
    end

    subgraph Infrastructure["基础设施层 (Infrastructure)"]
        Config["config.ts<br/>配置管理<br/>• proxyPort: 8080<br/>• upstreamPort: 18090<br/>• 健康检查配置"]
        Logger["logger.ts<br/>日志系统<br/>• info()<br/>• error()<br/>• JSON 格式输出"]
    end

    subgraph Entry["应用入口层 (Application Entry)"]
        Index["index.ts<br/>主入口<br/>• main()<br/>• shutdown()<br/>• 信号处理"]
    end

    C --> Server
    Server --> Proxy
    Server --> ProjectMgr
    Proxy --> OpenCode
    ProjectMgr --> OpenCode
    PM --> OpenCode
    Index --> PM
    Index --> Server
    Server -.依赖.-> Config
    Server -.依赖.-> Logger
    Proxy -.依赖.-> Config
    Proxy -.依赖.-> Logger
    ProjectMgr -.依赖.-> Config
    ProjectMgr -.依赖.-> Logger
    PM -.依赖.-> Config
    PM -.依赖.-> Logger

    style Client fill:#e1f5ff
    style ProxyServer fill:#fff4e1
    style Upstream fill:#e8f5e9
    style ProcessMgr fill:#f3e5f5
    style Infrastructure fill:#fce4ec
    style Entry fill:#fff9c4
```

## 数据流向

### 1. 启动流程

```mermaid
sequenceDiagram
    participant Main as index.ts (main)
    participant PM as process-manager.ts
    participant OC as OpenCode 进程
    participant Server as server.ts

    Main->>PM: spawnOpencode()
    PM->>OC: Bun.spawn()<br/>opencode serve --hostname 127.0.0.1 --port 18090
    activate OC

    Main->>PM: waitForReady()
    loop 健康检查轮询 (每 500ms)
        PM->>OC: fetch(/global/health)
        alt 服务就绪
            OC-->>PM: 200 OK
            PM-->>Main: 就绪
        else 未就绪
            OC-->>PM: 连接失败
            Note over PM: 继续轮询 (最多 15s)
        end
    end

    Main->>Server: startServer()
    Server->>Server: Bun.serve()<br/>监听 Port 8080
    activate Server
    Note over Server: 代理服务器启动完成
```

### 2. 请求代理流程

```mermaid
sequenceDiagram
    participant Client as 客户端
    participant Server as server.ts
    participant Proxy as proxy.ts
    participant ProjectMgr as project-manager.ts
    participant OpenCode as OpenCode 服务

    Client->>Server: HTTP 请求 /api/*

    alt 路由: /api/global/event
        Server->>Proxy: proxySSE(req, server)
        Proxy->>Proxy: server.timeout(req, 0)<br/>禁用超时
        Proxy->>OpenCode: fetch(/global/event)
        OpenCode-->>Proxy: SSE 流响应
        Proxy-->>Client: Content-Type: text/event-stream
    else 路由: /api/global/health
        Server->>Proxy: proxyRequest(req)
        Proxy->>Proxy: URL 转换: /api/xxx → /xxx
        Proxy->>OpenCode: fetch(/global/health)
        OpenCode-->>Proxy: 响应
        Proxy-->>Client: 透传响应
    else 路由: /api/projects
        Server->>ProjectMgr: listProjects()
        ProjectMgr->>OpenCode: fetch(/project)
        OpenCode-->>ProjectMgr: 项目列表 JSON
        ProjectMgr-->>Server: 返回数据
        Server-->>Client: Response.json(projects)
    else 路由: /api/projects/current
        Server->>ProjectMgr: getCurrentProject()
        ProjectMgr->>OpenCode: fetch(/project/current)
        OpenCode-->>ProjectMgr: 当前项目 JSON
        ProjectMgr-->>Server: 返回数据
        Server-->>Client: Response.json(project)
    else 路由: /api/* (通用)
        Server->>Proxy: proxyRequest(req)
        Proxy->>Proxy: URL 转换: /api/xxx → /xxx
        Proxy->>OpenCode: fetch(upstream)
        alt 请求成功
            OpenCode-->>Proxy: 响应
            Proxy-->>Client: 透传响应
        else 请求失败
            Proxy-->>Client: 502 Bad Gateway
        end
    else 其他路径
        Server-->>Client: 404 Not Found
    end
```

### 3. 项目管理流程

```mermaid
sequenceDiagram
    participant Client as 客户端
    participant Server as server.ts
    participant ProjectMgr as project-manager.ts
    participant OpenCode as OpenCode 服务<br/>(Port: 18090)

    alt 获取项目列表
        Client->>Server: GET /api/projects
        Server->>ProjectMgr: listProjects()
        ProjectMgr->>OpenCode: fetch(http://127.0.0.1:18090/project)
        alt 请求成功
            OpenCode-->>ProjectMgr: 200 OK + 项目列表 JSON
            ProjectMgr-->>Server: 返回项目数组
            Server-->>Client: Response.json(projects)
        else 请求失败
            OpenCode-->>ProjectMgr: 错误响应
            ProjectMgr->>ProjectMgr: logger.error()
            ProjectMgr-->>Server: 抛出异常
            Server-->>Client: 500 Internal Server Error
        end
    else 获取当前项目
        Client->>Server: GET /api/projects/current
        Server->>ProjectMgr: getCurrentProject()
        ProjectMgr->>OpenCode: fetch(http://127.0.0.1:18090/project/current)
        alt 请求成功
            OpenCode-->>ProjectMgr: 200 OK + 项目信息 JSON
            ProjectMgr-->>Server: 返回项目对象
            Server-->>Client: Response.json(project)
        else 请求失败
            OpenCode-->>ProjectMgr: 错误响应
            ProjectMgr->>ProjectMgr: logger.error()
            ProjectMgr-->>Server: 抛出异常
            Server-->>Client: 500 Internal Server Error
        end
    end
```

### 4. 关闭流程

```mermaid
sequenceDiagram
    participant Signal as SIGINT/SIGTERM 信号
    participant Main as index.ts
    participant Server as server.ts
    participant PM as process-manager.ts
    participant OC as OpenCode 进程

    Signal->>Main: 接收信号
    Main->>Main: shutdown()

    Main->>Server: stopServer()
    Server->>Server: server.stop()
    Note over Server: 停止接受新请求
    deactivate Server
    Server-->>Main: 服务器已停止

    Main->>PM: killOpencode()
    PM->>OC: proc.kill("SIGTERM")
    Note over OC: 优雅终止进程
    deactivate OC
    PM->>PM: proc = null
    PM-->>Main: 进程已终止

    Main->>Main: process.exit(0)
    Note over Main: 主进程退出
```

## 核心模块说明

### 1. index.ts - 应用入口

- **职责**: 应用生命周期管理
- **功能**:
  - 启动流程编排 (spawn → wait → serve)
  - 信号处理 (SIGINT/SIGTERM)
  - 优雅关闭
  - 错误处理

### 2. process-manager.ts - 进程管理

- **职责**: OpenCode 进程生命周期管理
- **功能**:
  - `spawnOpencode()`: 启动 OpenCode 子进程
  - `waitForReady()`: 健康检查轮询 (500ms 间隔，15s 超时)
  - `killOpencode()`: 终止子进程
- **依赖**: config, logger

### 3. server.ts - HTTP 服务器

- **职责**: HTTP 服务器和路由管理
- **功能**:
  - Bun.serve 服务器启动
  - 路由定义和分发
  - 特殊路由处理 (/api/projects, /api/projects/current)
  - 通用代理路由 (/api/\*)
- **依赖**: config, logger, proxy, project-manager

### 4. proxy.ts - 请求代理

- **职责**: HTTP 请求转发和 SSE 流处理
- **功能**:
  - `proxyRequest()`: 通用 HTTP 请求代理
    - URL 路径转换 (/api → /)
    - 请求方法、头部、body 透传
    - 错误处理 (502 Bad Gateway)
  - `proxySSE()`: Server-Sent Events 流代理
    - 禁用请求超时
    - 设置 SSE 响应头
    - 流式响应传输
- **依赖**: config, logger

### 5. project-manager.ts - 项目管理

- **职责**: 项目信息获取和管理
- **功能**:
  - `listProjects()`: 获取项目列表
  - `getCurrentProject()`: 获取当前项目
  - 错误处理和日志记录
- **依赖**: config, logger

### 6. config.ts - 配置管理

- **职责**: 集中式配置管理
- **配置项**:
  - `proxyPort`: 代理服务器端口 (默认 8080)
  - `upstreamPort`: OpenCode 服务端口 (默认 18090)
  - `upstreamBase`: 上游服务基础 URL
  - `healthCheckInterval`: 健康检查间隔 (默认 500ms)
  - `healthCheckTimeout`: 健康检查超时 (默认 15s)
  - `opencodeBin`: OpenCode 可执行文件路径

### 7. logger.ts - 日志系统

- **职责**: 结构化日志输出
- **功能**:
  - `info()`: 信息日志 → stdout
  - `error()`: 错误日志 → stderr
  - JSON 格式输出
  - 时间戳记录

## 端口和网络

| 端口  | 服务             | 说明                   |
| ----- | ---------------- | ---------------------- |
| 8080  | Proxy Server     | 对外提供的代理服务端口 |
| 18090 | OpenCode Service | 内部 OpenCode 服务端口 |

## 环境变量

| 变量名                | 默认值   | 说明                    |
| --------------------- | -------- | ----------------------- |
| PROXY_PORT            | 8080     | 代理服务器监听端口      |
| UPSTREAM_PORT         | 18090    | OpenCode 服务端口       |
| HEALTH_CHECK_INTERVAL | 500      | 健康检查间隔 (ms)       |
| HEALTH_CHECK_TIMEOUT  | 15000    | 健康检查超时 (ms)       |
| OPENCODE_BIN          | opencode | OpenCode 可执行文件路径 |

## API 路由映射

| 客户端请求                | 代理转发           | 处理方式       |
| ------------------------- | ------------------ | -------------- |
| GET /api/global/event     | → /global/event    | SSE 流代理     |
| GET /api/global/health    | → /global/health   | HTTP 代理      |
| GET /api/projects         | → /project         | 项目管理器处理 |
| GET /api/projects/current | → /project/current | 项目管理器处理 |
| _ /api/_                  | → /\*              | 通用 HTTP 代理 |

## 技术栈

- **运行时**: Bun 1.3.10
- **语言**: TypeScript
- **HTTP 服务器**: Bun.serve (原生)
- **进程管理**: Bun.spawn
- **日志格式**: JSON

## 错误处理策略

1. **启动失败**: 记录错误日志，终止 OpenCode 进程，退出主进程 (exit code 1)
2. **健康检查超时**: 抛出异常，触发启动失败流程
3. **代理请求失败**: 返回 502 Bad Gateway，记录错误日志
4. **项目管理失败**: 返回 500 Internal Server Error，记录错误日志

## 优雅关闭机制

1. 捕获 SIGINT/SIGTERM 信号
2. 停止 HTTP 服务器 (停止接受新请求)
3. 终止 OpenCode 子进程 (SIGTERM)
4. 退出主进程 (exit code 0)
