# 多平台采集（Multi-platform Collector）

面向「研究者」的通用多平台内容采集 Harness 插件。在侧边栏打开「多平台采集」面板，
输入任意搜索关键词、选择平台、扫码登录后，即可采集 B站 / 知乎 / 微博 / 抖音 / 小红书 / 快手
上的相关内容，输出统一的 18 列数据表（主题无关）。

## 功能

- 独立侧边栏面板：关键词、平台、条数由用户**自己输入**，不写死
- **扫码登录**：点「扫码登录」自动弹出浏览器，用手机扫码即可（无需复制 cookie）
- 6 平台：B站（无需登录）、知乎、微博、抖音、小红书、快手
- 统一 18 列输出：标题、作者、内容形式、时长档、热度档、点赞/评论/转发/播放等
- **逐平台采集报告**：每次搜索显示每平台成功/失败明细（失败原因可见，登录过期会提示重新登录）
- **搜索历史**：自动保存每次搜索，可回看历史批次、事后补导出 CSV / Excel；每条历史带 `✕` 删除按钮，另有「全部删除」，均只删记录与缓存，不动已导出的文件

## 使用

1. 在侧边栏点击「多平台采集」图标打开面板
2. 输入搜索关键词（任意主题，例如「AI」「美食」「旅行」）
3. 选择平台（默认全部）
4. 需要登录的平台先点「扫码登录」，在弹出的浏览器里用手机扫码
5. 点「开始采集」，结果以表格展示；上方「逐平台采集报告」显示每平台成功/失败
6. 点「导出 csv + xlsx」保存结果；「历史搜索」可回看之前批次并补导出，点条目右侧 `✕` 删除该条、或点「全部删除」清空（都只删记录，已导出的文件保留）
7. 若采集报错或想确认依赖就绪，点面板上的「环境自检」查看 Python / playwright / curl_cffi / httpx / openpyxl 状态

## 一键安装（首次加载自动完成）

插件**首次加载时自动安装全部依赖**，无需手动 pip install 或 git clone。安装进度实时显示在面板顶部：

- ✅ **Python 库**：从 GitHub 克隆 `multicrawl` 仓库
- ✅ **Python 依赖**：`pip install --target` 装到插件私有目录（curl_cffi、httpx、playwright、openpyxl、opencv-python 等 13 项）
- ✅ **Git 依赖**：克隆 `Spider_XHS`（小红书签名）与 `MediaCrawler`（备用采集通道）

所有文件集中在**一个目录**，不散落：

| 模式 | 依赖根目录 | 适用 |
|---|---|---|
| **默认（A）** | `<插件目录>/.runtime/` | 开箱即用，无需配置 |
| **自定义（C）** | `config.rootDir` 或环境变量 `MULTICRAWL_ROOT_DIR` 指定 | 想统一放到工作区 |

装完前的安装中状态会显示每一步 ✓/✗；失败可点面板上的「重新安装依赖」重试。安装期间采集按钮会暂时禁用。

> **环境要求**：本机需有 Python 3.9+（`config.python` → `MULTICRAWL_PYTHON` → dsh 自带 Python → PATH `python`）与 Git；快手采集 / 扫码登录另需本机 Edge 浏览器（抖音走直连接口无需 Edge）。签名 JS 用 node 执行（dsh 自带）。

## 配置（一般无需修改）

默认零配置即可用。`cordis.patch.yml` 支持的可选覆盖：

```yaml
- insert:
    - id: multicrawl
      name: '@local/multicrawl'
      config:
        python: python                    # Python 可执行文件（PATH 名或绝对路径）
        rootDir: ''                       # 依赖根目录（留空 = 插件私有 .runtime/）
        libDir: ''                        # 手动覆盖 multicrawl 库 src/ 目录（开发模式）
        depsDir: ''                       # 手动覆盖 pip 依赖目录
        tmpDir: ''                        # 手动覆盖浏览器临时目录
        spiderXhsDir: ''                  # 手动覆盖 Spider_XHS 目录
        mediaCrawlerDir: ''               # 手动覆盖 MediaCrawler 目录
        graceMs: 300000                   # 子进程超时（扫码等待，默认 5 分钟）
```

高级：想换依赖源可设 `MULTICRAWL_GIT`（git 可执行文件）、`MULTICRAWL_PYTHON`、`MULTICRAWL_ROOT_DIR` 环境变量。

## 登录态存储

扫码登录后的凭证保存在用户目录 `~/.multicrawl/`（`credentials.json` + `browser_profile/`），
删除该目录即可清除登录态。

仅在明确失效（如 401/403）时，库才会清空该平台凭证并在面板显示「·登录过期」，
点「重新登录」扫码即可恢复。平台风控（抖音 `verify_check`、小红书「没有权限」）会
**保留凭证**，点「刷新」或稍后重试即可，不要重新登录。

## 合规

仅用于个人学习研究，采集平台公开聚合数据，请求已限流。请遵守各平台服务条款，勿高频批量采集。
