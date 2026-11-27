# Windows 本地开发启动指南

本文档针对 **Windows 本地开发** 场景，提供 Docker 一键启动和非 Docker 源码启动两种方式。

---

## 方式一：Docker 一键启动（推荐试用）

> 适合快速体验，不需要搭建 Java/Node 环境。

### 前置条件

- [Docker Desktop](https://www.docker.com/products/docker-desktop/) 已安装并运行
- Docker Desktop 资源分配 ≥ **4GB 内存**（Settings → Resources → Memory）
- 验证：`docker compose version` 能输出版本

### 步骤

```powershell
# 1. 进入项目目录
cd D:\space\codex\github\xiaozhi\xiaozhi-esp32-server-java

# 2. 复制环境配置文件
copy .env.example .env
```

编辑 `.env`，填入本机局域网 IP（设备连接需要）：

```ini
# .env 中找到 HOST_IP，改成你的局域网 IP
# PowerShell 中查看 IP：(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.InterfaceAlias -notmatch 'Loopback' }).IPAddress
HOST_IP=192.168.1.100
```

```powershell
# 3. 一键拉起全部 5 个容器（MySQL + Redis + Server + Dialogue + Web）
docker compose up -d

# 4. 等待所有服务 healthy（首次约 1-2 分钟）
docker compose ps
```

### 访问

| 服务 | 地址 |
|------|------|
| 管理界面 | http://localhost:8084 |
| 后台 API | http://localhost:8091 |
| 设备 WebSocket | ws://localhost:8092/ws/xiaozhi/v1/ |
| 网页聊天（独立） | http://localhost:8084/talk |

默认账号 **admin / 123456**，登录后配一个大模型密钥即可对话（配置管理 → 模型配置 → 新增）。

### 常用命令

```powershell
docker compose ps                                # 查看状态
docker compose logs -f server                    # 查看 server 日志
docker compose logs -f dialogue                  # 查看 dialogue 日志
docker compose restart server dialogue           # 重启后端服务
docker compose pull; docker compose up -d        # 升级到最新镜像
docker compose down                              # 停止（数据保留）
docker compose down -v                           # 停止并删除全部数据
```

### 从源码构建镜像

如果改了 Java/Web 代码想用 Docker 验证：

```powershell
docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
```

> 首次构建需编译 + 下载约 1.5GB 模型，耗时 20-40 分钟。

---

## 方式二：源码启动（开发调试）

> 适合日常开发，支持热更新和断点调试。

### 1. 环境准备

| 依赖 | 版本 | 验证命令 |
|------|------|----------|
| JDK 21 | `D:\develop\java\jdk21` 已安装 | `java -version` |
| Maven | `D:\develop\maven\apache-maven-3.6.3` 已安装 | `mvn -v` |
| Node.js | ≥ 20.19 或 ≥ 22.12 | `node -v` |
| Git Bash | 随 Git for Windows 安装 | 下载脚本需要 |

设置 `JAVA_HOME` 确保使用 JDK 21：

```powershell
# 当前会话生效
$env:JAVA_HOME = "D:\develop\java\jdk21"

# 或永久写入用户环境变量
[Environment]::SetEnvironmentVariable("JAVA_HOME", "D:\develop\java\jdk21", "User")
```

### 2. 启动中间件（Docker 容器）

最省事的方式，只跑 MySQL + Redis 容器：

```powershell
docker compose -f docker-compose-db.yml up -d
```

这会启动：
- **MySQL 8.0** — `localhost:3306`，库名 `xiaozhi`，用户 `xiaozhi`/`123456`
- **Redis 7** — `localhost:6379`，无密码

> 与 `application-common.yml` 中的默认配置完全对齐，无需改任何配置。

<details>
<summary>不用 Docker？手动安装 MySQL + Redis</summary>

**MySQL 8.0**：从 [MySQL Installer](https://dev.mysql.com/downloads/installer/) 安装，然后建库：

```sql
CREATE DATABASE xiaozhi CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'xiaozhi'@'localhost' IDENTIFIED BY '123456';
GRANT ALL PRIVILEGES ON xiaozhi.* TO 'xiaozhi'@'localhost';
FLUSH PRIVILEGES;
```

**Redis**：Windows 上可用 [Memurai](https://www.memurai.com/) 或 WSL2 中安装 redis-server。

无需导入 SQL 文件，Flyway 首次启动会自动建表。

</details>

### 3. 下载模型和原生库

在 **Git Bash**（非 PowerShell）中执行：

```bash
cd /d/space/codex/github/xiaozhi/xiaozhi-esp32-server-java

# 基础依赖（VAD 模型 + 原生库），必须下载
./scripts/download_base.sh

# 本地语音识别模型（可选，不下载则只能用云端 STT）
./scripts/download_stt.sh

# 本地语音合成模型（可选，默认用免费的 Edge TTS）
./scripts/download_tts.sh

# 或一次全部下载
./scripts/download_models.sh
```

> 如果不需要本地语音识别/合成，只下 `download_base.sh` 即可。

### 4. 编译并启动后端

**方式 A：使用启动脚本（推荐）**

```powershell
# 如果 PowerShell 提示脚本被禁止执行
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass

# 确保使用 JDK 21
$env:JAVA_HOME = "D:\develop\java\jdk21"

# 自检 → 编译 → 启动 server(8091) + dialogue(8092)
bin\all.ps1 start

# 其他命令
bin\all.ps1 status    # 查看状态
bin\all.ps1 stop      # 停止
bin\all.ps1 restart   # 重启
```

**方式 B：手动启动（调试用）**

```powershell
$env:JAVA_HOME = "D:\develop\java\jdk21"

# 编译全部模块
mvn clean install -DskipTests

# 终端 1：启动 server（管理后台 API，端口 8091）
java -Djava.library.path=lib -jar xiaozhi-server\target\xiaozhi-server-6.1.0.jar

# 终端 2：启动 dialogue（设备对话服务，端口 8092）
java -Djava.library.path=lib -jar xiaozhi-dialogue\target\xiaozhi-dialogue-6.1.0-exec.jar
```

> 也可以在 IntelliJ IDEA 中直接运行 `XiaozhiServerApplication` 和 `XiaozhiDialogueApplication`，
> 记得在 VM Options 中加 `-Djava.library.path=lib`。

### 5. 启动前端（开发模式）

```powershell
cd web
npm install        # 首次或依赖变更后执行
npm run dev        # Vite dev server，端口 8084
```

Vite 开发服务器自动代理：
- `/api/*` → `http://localhost:8091`（server）
- `/ws/*` → `http://localhost:8092`（dialogue WebSocket）
- `/audio/*`、`/uploads/*` → `http://localhost:8091`

### 6. 访问与配置

打开 http://localhost:8084，账号 **admin / 123456**。

**首次使用必须配大模型**：配置管理 → 模型配置 → 新增，选服务商填 API Key。

| 服务商 | 要填什么 |
|--------|----------|
| DeepSeek / ZHIPU-AI | API Key |
| Ollama（本地模型） | 接口地址 `http://localhost:11434` |
| OpenAI-API-Compatible | 兼容接口地址 + Key |

然后到 角色配置 → 编辑角色，绑定模型、语音识别、语音合成，就可以通过网页聊天体验了。

---

## 架构与端口一览

```
┌─────────────────────────────────────────────────────────────┐
│  浏览器 http://localhost:8084                                │
│  ├─ /api/*          ──→  server   (localhost:8091)          │
│  ├─ /ws/*           ──→  dialogue (localhost:8092) WebSocket│
│  └─ 页面/静态资源     ←─  Vite dev server / Nginx            │
├─────────────────────────────────────────────────────────────┤
│  xiaozhi-server   :8091  管理后台 REST API, OTA, Flyway     │
│  xiaozhi-dialogue :8092  设备/网页 WebSocket 语音对话        │
├─────────────────────────────────────────────────────────────┤
│  MySQL            :3306  数据存储                            │
│  Redis            :6379  缓存 + 会话                        │
└─────────────────────────────────────────────────────────────┘
```

## 两种方式对比

| | Docker 一键 | 源码启动 |
|---|---|---|
| 搭建耗时 | 5 分钟 | 30-60 分钟 |
| 适用场景 | 快速体验、集成测试 | 日常开发、断点调试 |
| 代码修改 | 需重新 build 镜像 | 后端重启、前端热更新 |
| 模型/原生库 | 镜像已内置 | 需手动下载 |
| 资源占用 | Docker Desktop 4GB+ | 单进程各 ~512MB |
| 中间件 | 全部容器化 | 可混合（DB 容器 + 源码后端） |

## 常见问题

**Q: PowerShell 提示 `&&` 不是有效分隔符？**
> PowerShell 用 `;` 替代 `&&`，或升级到 PowerShell 7+。

**Q: Maven 编译报 `sherpa-onnx` 找不到？**
> 手动安装到本地仓库：
> ```powershell
> mvn install:install-file "-Dfile=repo\com\k2fsa\sherpa-onnx\1.12.21\sherpa-onnx-1.12.21.jar" "-DpomFile=repo\com\k2fsa\sherpa-onnx\1.12.21\sherpa-onnx-1.12.21.pom"
> ```

**Q: JDK 版本不对，系统默认 Java 17？**
> 临时切换：`$env:JAVA_HOME = "D:\develop\java\jdk21"`，或在启动脚本前设置 `$env:JAVA_BIN`。

**Q: MySQL 连不上？**
> 检查 Docker 容器状态：`docker compose -f docker-compose-db.yml ps`。
> 自装的 MySQL 确认服务已启动且端口 3306 可达。

**Q: 下载脚本 `.sh` 在 PowerShell 中无法执行？**
> 下载脚本是 bash 脚本，必须在 **Git Bash** 中执行，不支持 PowerShell。

**Q: 前端 `npm run dev` 报错？**
> 确认 Node.js 版本 ≥ 20.19 或 ≥ 22.12，先执行 `npm install`。
