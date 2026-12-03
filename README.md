# 多平台采集（Multi-platform Collector）

面向「文科学生」的通用多平台内容采集 Harness 插件。在侧边栏打开「多平台采集」面板，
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

## 环境要求

插件通过子进程调用本机 Python 执行采集，需要：

- **Python 3.9+**：插件自动探测 Python（`config.python` → 环境变量 `MULTICRAWL_PYTHON` → dsh 自带 Python → PATH 里的 `python`）。若自动探测不对，可用 `MULTICRAWL_PYTHON` 显式指定
- **multicrawl 库**：插件依赖独立的 multicrawl Python 库（不在插件内内置）。两种方式二选一：
  - `pip install multicrawl`（推荐，装进 Python 的 site-packages）
  - 或用 `config.libDir` / 环境变量 `MULTICRAWL_LIB_DIR` 指定本地库目录（如 git clone 仓库的 `src/` 目录）
- 各平台依赖：
  - B站 / 知乎 / 微博：无需额外依赖（Python 标准库）
  - 抖音：`pip install curl_cffi httpx`
  - 快手：`pip install playwright httpx`（浏览器用本机 Edge）
  - 小红书：Spider_XHS 库 + node（见下）
- Playwright 浏览器：快手采集 / 扫码登录需要本机 Edge（`channel="msedge"`）；抖音走直连接口，无需 Edge

小红书 Spider_XHS：从 GitHub 克隆（不写死本地路径）：

```bash
git clone https://github.com/cv-cat/Spider_XHS.git
```

插件会在「项目同级目录」或环境变量 `SPIDER_XHS_DIR` 指定的位置查找；签名 JS 用 node 跑。

## 配置

在 `cordis.patch.yml` 里给插件行传参（无 schema 校验，直接读取）：

```yaml
- insert:
    - id: multicrawl
      name: '@local/multicrawl'
      config:
        python: python                    # Python 可执行文件（PATH 名或绝对路径）
        libDir: ''                        # multicrawl 库目录（可选；留空依赖 pip install，开发模式指向本地仓库 src/）
        depsDir: ''                       # 额外 pip 依赖目录（site-packages 不可写时使用）
        tmpDir: ''                        # 浏览器临时目录（系统 %TEMP% 不可写时设置）
        spiderXhsDir: ''                  # Spider_XHS 目录（可选；默认用项目同级 + 环境变量）
        graceMs: 300000                   # 子进程超时（扫码等待，默认 5 分钟）
```

> **发布前注意**：当前 `cordis.patch.yml` 里的 `libDir` / `depsDir` / `tmpDir` 是开发机
> 的绝对路径，发布到插件市场前应删除或留空（目标用户通过 `pip install multicrawl` 安装库）。

## 登录态存储

扫码登录后的凭证保存在用户目录 `~/.multicrawl/`（`credentials.json` + `browser_profile/`），
删除该目录即可清除登录态。

仅在明确失效（如 401/403）时，库才会清空该平台凭证并在面板显示「·登录过期」，
点「重新登录」扫码即可恢复。平台风控（抖音 `verify_check`、小红书「没有权限」）会
**保留凭证**，点「刷新」或稍后重试即可，不要重新登录。

## 合规

仅用于个人学习研究，采集平台公开聚合数据，请求已限流。请遵守各平台服务条款，勿高频批量采集。
